import { errorMessage, errorName, PrintError } from '../errors'
import type { UsbSupport } from '../types'
import { withAbort } from '../util'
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
    const { device } = this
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
        else await new Promise((resolve) => setTimeout(resolve, 100))
      }
    } catch {
      // see above
    }
  }

  readonly #onDisconnected = (event: USBConnectionEvent): void => {
    if (event.device === this.device) this.handleLinkLost()
  }
}
