import { errorMessage, errorName, PrintError } from '../errors'
import type { UsbSupport } from '../types'
import { delay, withAbort } from '../util'
import { BaseTransport } from './transport'

const PRINTER_CLASS = 7
const VENDOR_CLASS = 0xff

interface UsbEndpoints {
  interfaceNumber: number
  alternateSetting: number
  out: number
  in: USBEndpoint | null
}

/** Finds the printer-class interface, or a vendor-specific one, with a bulk OUT endpoint. */
export function findPrinterInterface(configuration: USBConfiguration): UsbEndpoints | null {
  for (const wantedClass of [PRINTER_CLASS, VENDOR_CLASS]) {
    for (const usbInterface of configuration.interfaces) {
      for (const alternate of usbInterface.alternates) {
        if (alternate.interfaceClass !== wantedClass) continue
        const bulk = alternate.endpoints.filter((endpoint) => endpoint.type === 'bulk')
        const out = bulk.find((endpoint) => endpoint.direction === 'out')
        if (!out) continue
        return {
          interfaceNumber: usbInterface.interfaceNumber,
          alternateSetting: alternate.alternateSetting,
          out: out.endpointNumber,
          in: bulk.find((endpoint) => endpoint.direction === 'in') ?? null,
        }
      }
    }
  }
  return null
}

function hex(value: number): string {
  return value.toString(16).padStart(4, '0')
}

export function usbDeviceId(device: USBDevice): string {
  return `${hex(device.vendorId)}:${hex(device.productId)}:${device.serialNumber ?? ''}`
}

/** Opens the device and claims its printer interface. After an error the caller has to close it. */
async function openPrinterInterface(device: USBDevice, signal: AbortSignal): Promise<UsbEndpoints> {
  try {
    await withAbort(device.open(), signal)
    if (!device.configuration) await withAbort(device.selectConfiguration(1), signal)
  } catch (error) {
    if (error instanceof PrintError) throw error
    // On Linux this usually means that udev does not give the user access to the device.
    const code = errorName(error) === 'SecurityError' ? 'permission-denied' : 'connect-failed'
    throw new PrintError(code, errorMessage(error), { cause: error })
  }
  const endpoints = device.configuration && findPrinterInterface(device.configuration)
  if (!endpoints)
    throw new PrintError('no-compatible-interface', 'The device has no printer interface')
  try {
    await withAbort(device.claimInterface(endpoints.interfaceNumber), signal)
    if (endpoints.alternateSetting !== 0) {
      await withAbort(
        device.selectAlternateInterface(endpoints.interfaceNumber, endpoints.alternateSetting),
        signal,
      )
    }
  } catch (error) {
    if (error instanceof PrintError) throw error
    // Typically the operating system's own printer driver (usblp, usbprint) holds the interface.
    throw new PrintError('interface-busy', errorMessage(error), { cause: error })
  }
  return endpoints
}

/** The model in an IEEE 1284 device ID such as `MFG:Phomemo;CMD:XPP,XL;MDL:M220;CLS:PRINTER;`. */
export function parseDeviceIdModel(deviceId: string): string | null {
  for (const field of deviceId.split(';')) {
    const [key = '', ...value] = field.split(':')
    if (!['MDL', 'MODEL'].includes(key.trim().toUpperCase())) continue
    return value.join(':').trim() || null
  }
  return null
}

const DEVICE_ID_TIMEOUT_MS = 2000

/**
 * Asks a printer for its model with GET_DEVICE_ID, a standard request of the USB printer class. It
 * does not go through the print data, so it cannot end up in an unfinished image. `null` if the printer
 * does not say. Rejects if the device cannot be opened, because connecting would fail the same way.
 */
export async function readUsbModel(
  device: USBDevice,
  signal: AbortSignal,
  timeoutMs = DEVICE_ID_TIMEOUT_MS,
): Promise<string | null> {
  const isPrinter = device.configurations.some((configuration) =>
    configuration.interfaces.some(({ alternates }) =>
      alternates.some(({ interfaceClass }) => interfaceClass === PRINTER_CLASS),
    ),
  )
  if (!isPrinter) return null
  // A connection of this page may be using the device; then it stays open.
  const wasOpen = device.opened
  const timeout = new AbortController()
  try {
    const endpoints = wasOpen
      ? device.configuration && findPrinterInterface(device.configuration)
      : await openPrinterInterface(device, signal)
    if (!endpoints) return null
    const request = device.controlTransferIn(
      {
        requestType: 'class',
        recipient: 'interface',
        request: 0,
        value: 0, // index of the configuration
        index: (endpoints.interfaceNumber << 8) | endpoints.alternateSetting,
      },
      1023,
    )
    const answer = await withAbort(
      Promise.race([request.catch(() => null), delay(timeoutMs, timeout.signal).then(() => null)]),
      signal,
    )
    if (answer?.status !== 'ok' || !answer.data || answer.data.byteLength <= 2) return null
    // The first two bytes are the length, which some printers get wrong.
    const { buffer, byteOffset, byteLength } = answer.data
    const text = new TextDecoder().decode(new Uint8Array(buffer, byteOffset + 2, byteLength - 2))
    return parseDeviceIdModel(text.replaceAll('\0', ''))
  } finally {
    timeout.abort()
    // Closing also ends a request that is still waiting.
    if (!wasOpen && device.opened) await device.close().catch(() => undefined)
  }
}

export class WebUsbTransport extends BaseTransport {
  readonly kind = 'usb'
  readonly device: USBDevice
  protected readonly chunkSize: number
  protected readonly chunkDelayMs: number
  protected readonly chunkWriteMs = 5
  #endpoints: UsbEndpoints | null = null

  constructor(device: USBDevice, support: UsbSupport) {
    super()
    this.device = device
    this.chunkSize = support.chunkSize
    this.chunkDelayMs = support.chunkDelayMs
  }

  get deviceId(): string {
    return usbDeviceId(this.device)
  }

  get deviceName(): string {
    return this.device.productName ?? ''
  }

  get canReceive(): boolean {
    return this.#endpoints?.in != null
  }

  protected async open(signal: AbortSignal): Promise<void> {
    const endpoints = await openPrinterInterface(this.device, signal)
    this.#endpoints = endpoints
    navigator.usb.addEventListener('disconnect', this.#onDisconnected)
    if (endpoints.in) void this.#readLoop(endpoints.in, this.link.signal)
  }

  protected async writeChunk(chunk: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!this.#endpoints) throw new PrintError('disconnected', 'The printer is not connected')
    let result: USBOutTransferResult
    try {
      result = await this.device.transferOut(this.#endpoints.out, chunk)
    } catch (error) {
      // NotFoundError: unplugged. The disconnect event may only follow later.
      if (errorName(error) === 'NotFoundError' || !this.device.opened) {
        this.handleLinkLost()
        throw new PrintError('disconnected', errorMessage(error), { cause: error })
      }
      throw new PrintError('write-failed', errorMessage(error), { cause: error })
    }
    if (result.status === 'stall')
      await this.device.clearHalt('out', this.#endpoints.out).catch(() => undefined)
    if (result.status !== 'ok' || result.bytesWritten !== chunk.length) {
      throw new PrintError(
        'write-failed',
        `USB transfer ${result.status}, ${result.bytesWritten} of ${chunk.length} bytes`,
      )
    }
  }

  protected async close(): Promise<void> {
    navigator.usb.removeEventListener('disconnect', this.#onDisconnected)
    this.#endpoints = null
    if (this.device.opened) await this.device.close()
  }

  async #readLoop(endpoint: USBEndpoint, link: AbortSignal): Promise<void> {
    // Ends with an error when the device is closed or unplugged. Status reports are optional,
    // so any other error just ends them, too.
    try {
      while (!link.aborted) {
        const { data, status } = await this.device.transferIn(
          endpoint.endpointNumber,
          endpoint.packetSize,
        )
        if (link.aborted || status !== 'ok') return
        if (data && data.byteLength > 0)
          this.emitData(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice())
        // Some devices answer every poll with an empty packet; do not spin.
        else await delay(100)
      }
    } catch {
      // see above
    }
  }

  readonly #onDisconnected = (event: USBConnectionEvent): void => {
    if (event.device === this.device) this.handleLinkLost()
  }
}
