import { afterEach, describe, expect, test } from 'bun:test'
import { PHOMEMO_BLE } from '../drivers/phomemo-status'
import { listPermittedPrinters } from '../discovery'
import { createDefaultRegistry } from '../drivers/registry'
import { bleUuid } from '../util'
import { assertSupported, chooserError } from './support'
import { WebBluetoothTransport } from './web-bluetooth'
import { findPrinterInterface, parseDeviceIdModel, readUsbModel, WebUsbTransport } from './web-usb'

const FAST = { retryDelayMs: 0, settleMs: 0, chunkDelayMs: 0 }

class FakeCharacteristic extends EventTarget {
  value?: DataView
  readonly writes: { data: Uint8Array; response: boolean }[] = []
  onWrite: () => void = () => undefined
  startError: (() => Error) | null = null
  readonly uuid: string
  readonly properties: { write: boolean; writeWithoutResponse: boolean; notify: boolean }

  constructor(uuid: string, properties: Partial<FakeCharacteristic['properties']>) {
    super()
    this.uuid = uuid
    this.properties = { write: false, writeWithoutResponse: false, notify: false, ...properties }
  }

  async writeValueWithoutResponse(data: Uint8Array) {
    this.onWrite()
    this.writes.push({ data: data.slice(), response: false })
  }

  async writeValueWithResponse(data: Uint8Array) {
    this.writes.push({ data: data.slice(), response: true })
  }

  async startNotifications() {
    if (this.startError) throw this.startError()
  }

  notify(...data: number[]) {
    this.value = new DataView(Uint8Array.from([99, ...data]).buffer, 1)
    this.dispatchEvent(new Event('characteristicvaluechanged'))
  }
}

class FakeBluetoothDevice extends EventTarget {
  readonly id = 'ble-1'
  readonly name = 'M220'
  connectErrors: Error[] = []
  connects = 0
  readonly services: Map<string, FakeCharacteristic[]>
  readonly gatt = {
    connected: false,
    connect: async () => {
      this.connects++
      const error = this.connectErrors.shift()
      if (error) throw error
      this.gatt.connected = true
      return this.gatt
    },
    disconnect: () => this.drop(),
    getPrimaryService: async (uuid: string) => {
      const characteristics = this.services.get(uuid)
      if (!characteristics) throw new DOMException('No service', 'NotFoundError')
      return { getCharacteristics: async () => characteristics }
    },
  }

  constructor(services: Record<string, FakeCharacteristic[]>) {
    super()
    this.services = new Map(Object.entries(services))
  }

  drop() {
    if (!this.gatt.connected) return
    this.gatt.connected = false
    this.dispatchEvent(new Event('gattserverdisconnected'))
  }
}

function phomemo() {
  const write = new FakeCharacteristic(bleUuid(0xff02), { write: true, writeWithoutResponse: true })
  const notify = new FakeCharacteristic(bleUuid(0xff03), { notify: true })
  const other = new FakeCharacteristic(bleUuid(0xff01), { writeWithoutResponse: true })
  const device = new FakeBluetoothDevice({ [bleUuid(0xff00)]: [other, write, notify] })
  return { device, write, notify }
}

function bluetooth(device: FakeBluetoothDevice, options = {}) {
  return new WebBluetoothTransport(device as unknown as BluetoothDevice, PHOMEMO_BLE, {
    ...FAST,
    ...options,
  })
}

function failure() {
  return new DOMException('Connection failed', 'NetworkError')
}

describe('WebBluetoothTransport', () => {
  test('writes 128-byte chunks without response to ff02', async () => {
    const { device, write } = phomemo()
    const transport = bluetooth(device)
    await transport.connect()
    const data = Uint8Array.from({ length: 300 }, (_, i) => i & 0xff)
    await transport.write(data)
    expect(write.writes.map((item) => [item.data.length, item.response])).toEqual([
      [128, false],
      [128, false],
      [44, false],
    ])
    expect(write.writes.flatMap((item) => [...item.data])).toEqual([...data])
  })

  test('paces chunks', async () => {
    const { device } = phomemo()
    const transport = bluetooth(device, { chunkDelayMs: 15 })
    await transport.connect()
    const start = performance.now()
    await transport.write(new Uint8Array(128 * 4))
    expect(performance.now() - start).toBeGreaterThan(50)
  })

  test('finds characteristics by property and falls back to writes with response', async () => {
    const write = new FakeCharacteristic('custom', { write: true })
    const transport = bluetooth(new FakeBluetoothDevice({ [bleUuid(0xffe0)]: [write] }))
    await transport.connect()
    expect(transport.canReceive).toBe(false)
    await transport.write(Uint8Array.of(1))
    expect(write.writes[0]?.response).toBe(true)
  })

  test("delivers notifications, respecting the view's offset", async () => {
    const { device, notify } = phomemo()
    const transport = bluetooth(device)
    const received: number[][] = []
    transport.onData((data) => received.push([...data]))
    await transport.connect()
    notify.notify(0x1a, 0x04, 50)
    expect(received).toEqual([[0x1a, 0x04, 50]])
  })

  test('retries connecting, then gives up', async () => {
    const { device } = phomemo()
    device.connectErrors = [failure(), failure()]
    await bluetooth(device).connect()
    expect(device.connects).toBe(3)
    device.drop()
    device.connectErrors = [failure(), failure(), failure()]
    const transport = bluetooth(device)
    await expect(transport.connect()).rejects.toMatchObject({ code: 'connect-failed' })
  })

  test('reconnects without notifications if enabling them kills the link', async () => {
    const { device, notify } = phomemo()
    notify.startError = () => {
      device.gatt.connected = false
      return new DOMException('GATT Error', 'NetworkError')
    }
    const transport = bluetooth(device)
    await transport.connect()
    expect([transport.state, transport.canReceive]).toEqual(['connected', false])
  })

  test('no known service', async () => {
    const transport = bluetooth(new FakeBluetoothDevice({}))
    await expect(transport.connect()).rejects.toMatchObject({ code: 'no-compatible-interface' })
  })

  test('losing the link rejects the write and is reported as unexpected; reconnecting works', async () => {
    const { device, write } = phomemo()
    const transport = bluetooth(device)
    const changes: unknown[] = []
    transport.onStateChange((change) => changes.push(change))
    await transport.connect()
    write.onWrite = () => {
      if (write.writes.length === 2) device.drop()
    }
    await expect(transport.write(new Uint8Array(1000))).rejects.toMatchObject({
      code: 'disconnected',
    })
    expect(write.writes.length).toBeLessThanOrEqual(3)
    expect(changes.at(-1)).toEqual({ state: 'disconnected', unexpected: true })
    write.onWrite = () => undefined
    await transport.connect()
    await transport.write(Uint8Array.of(1))
    await transport.disconnect()
    expect(changes.at(-1)).toEqual({ state: 'disconnected', unexpected: false })
  })

  test('after a failed write without response: never repeats the chunk, then asks for responses', async () => {
    const { device, write } = phomemo()
    write.properties.write = true
    const transport = bluetooth(device)
    await transport.connect()
    write.onWrite = () => {
      write.onWrite = () => undefined
      throw failure()
    }
    const written: number[] = []
    const onWritten = (byteCount: number) => written.push(byteCount)
    await expect(transport.write(new Uint8Array(300), { onWritten })).rejects.toMatchObject({
      code: 'write-failed',
    })
    expect(written).toEqual([])
    expect(transport.state).toBe('connected')
    const before = write.writes.length
    await transport.write(new Uint8Array(200), { onWritten })
    expect(written).toEqual([128, 72])
    expect(write.writes.slice(before).map((item) => item.response)).toEqual([true, true])
  })

  test('a write refused because another operation is pending is tried again', async () => {
    const { device, write } = phomemo()
    const transport = bluetooth(device)
    await transport.connect()
    let refusals = 2
    write.onWrite = () => {
      if (refusals-- > 0)
        throw new DOMException('GATT operation already in progress.', 'NetworkError')
    }
    await transport.write(Uint8Array.of(1))
    expect(refusals).toBe(-1)
  })

  test('the pacing can be overridden', async () => {
    const { device, write } = phomemo()
    const transport = bluetooth(device)
    await transport.connect()
    transport.setPacing({ chunkSize: 100 })
    await transport.write(new Uint8Array(250))
    expect(write.writes.map((item) => item.data.length)).toEqual([100, 100, 50])
    transport.setPacing(null)
    await transport.write(new Uint8Array(128))
    expect(write.writes).toHaveLength(4)
  })

  test('abort stops between chunks', async () => {
    const { device, write } = phomemo()
    const transport = bluetooth(device)
    await transport.connect()
    const controller = new AbortController()
    write.onWrite = () => controller.abort()
    await expect(transport.write(new Uint8Array(1000), controller)).rejects.toMatchObject({
      code: 'aborted',
    })
    expect(write.writes).toHaveLength(1)
    expect(transport.state).toBe('connected')
  })

  test('disconnecting while connecting wins', async () => {
    const { device } = phomemo()
    const transport = bluetooth(device, { settleMs: 20 })
    const connecting = transport.connect()
    await transport.disconnect()
    await expect(connecting).rejects.toMatchObject({ code: 'aborted' })
    expect([transport.state, device.gatt.connected]).toEqual(['disconnected', false])
  })
})

// Descriptor of a real M220, from the lsusb output in phomemo-tools issue 53, plus a CDC interface as on the M110.
const CONFIGURATION = {
  configurationValue: 1,
  interfaces: [
    {
      interfaceNumber: 1,
      alternates: [
        {
          alternateSetting: 0,
          interfaceClass: 10,
          endpoints: [{ endpointNumber: 3, direction: 'out', type: 'bulk', packetSize: 64 }],
        },
      ],
    },
    {
      interfaceNumber: 0,
      alternates: [
        {
          alternateSetting: 0,
          interfaceClass: 7,
          endpoints: [
            { endpointNumber: 1, direction: 'in', type: 'bulk', packetSize: 64 },
            { endpointNumber: 2, direction: 'out', type: 'bulk', packetSize: 64 },
          ],
        },
      ],
    },
  ],
}

/** Read from a real M220. */
const M220_DEVICE_ID = 'MFG: ;CMD:XPP,XL;MDL:M220;CLS:PRINTER;DES:LABEL PRINTER;'

class FakeUsbDevice {
  vendorId = 0x0483
  productId = 0x5740
  productName = 'USB Composite Device'
  serialNumber = '123'
  opened = false
  configuration: typeof CONFIGURATION | null = null
  configurations = [CONFIGURATION]
  /** `null`: never answers. */
  deviceId: string | null = M220_DEVICE_ID
  readonly calls: string[] = []
  readonly transfers: { endpoint: number; length: number }[] = []
  incoming: number[][] = []
  outcome: () => { status: string; bytesWritten?: number } = () => ({ status: 'ok' })
  claimError: Error | null = null

  async open() {
    this.opened = true
  }
  async close() {
    this.opened = false
  }
  async selectConfiguration(value: number) {
    this.calls.push(`configuration ${value}`)
    this.configuration = CONFIGURATION
  }
  async claimInterface(value: number) {
    if (this.claimError) throw this.claimError
    this.calls.push(`claim ${value}`)
  }
  async controlTransferIn(setup: USBControlTransferParameters) {
    this.calls.push(`control ${setup.requestType} ${setup.request} ${setup.index}`)
    if (this.deviceId === null) return new Promise(() => undefined)
    const text = new TextEncoder().encode(`${this.deviceId}\0`)
    const data = Uint8Array.of(0, text.length + 2, ...text)
    return { status: 'ok', data: new DataView(data.buffer) }
  }
  async clearHalt(direction: string, endpoint: number) {
    this.calls.push(`clearHalt ${direction} ${endpoint}`)
  }
  async transferOut(endpoint: number, data: Uint8Array) {
    const outcome = this.outcome()
    this.transfers.push({ endpoint, length: data.length })
    return { bytesWritten: data.length, ...outcome }
  }
  async transferIn() {
    const next = this.incoming.shift()
    if (!next) return new Promise(() => undefined)
    return { status: 'ok', data: new DataView(Uint8Array.from(next).buffer) }
  }
}

function setNavigator(value: unknown) {
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true })
}

function createUsb() {
  const usb = new EventTarget()
  setNavigator({ usb })
  const device = new FakeUsbDevice()
  const transport = new WebUsbTransport(device as unknown as USBDevice, {
    chunkSize: 1024,
    chunkDelayMs: 0,
  })
  return { usb, device, transport }
}

describe('WebUsbTransport', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  afterEach(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  })

  test('picks the printer-class interface and its bulk endpoints', () => {
    expect(findPrinterInterface(CONFIGURATION as unknown as USBConfiguration)).toMatchObject({
      interfaceNumber: 0,
      out: 2,
      in: { endpointNumber: 1 },
    })
  })

  test('connects, chunks and reads', async () => {
    const { device, transport } = createUsb()
    device.incoming = [[0x1a, 0x06, 0x89]]
    const received: number[][] = []
    transport.onData((data) => received.push([...data]))
    await transport.connect()
    await transport.write(new Uint8Array(2500))
    expect(device.calls).toEqual(['configuration 1', 'claim 0'])
    expect(device.transfers).toEqual([1024, 1024, 452].map((length) => ({ endpoint: 2, length })))
    expect(received).toEqual([[0x1a, 0x06, 0x89]])
    expect(transport.deviceId).toBe('0483:5740:123')
    await transport.disconnect()
    expect(device.opened).toBe(false)
  })

  test('clears a stall and fails', async () => {
    const { device, transport } = createUsb()
    await transport.connect()
    device.outcome = () => ({ status: 'stall', bytesWritten: 0 })
    await expect(transport.write(Uint8Array.of(1))).rejects.toMatchObject({ code: 'write-failed' })
    expect(device.calls).toContain('clearHalt out 2')
  })

  test('unplugging ends a transfer that hangs', async () => {
    const { usb, device, transport } = createUsb()
    await transport.connect()
    device.transferOut = () => new Promise(() => undefined)
    const writing = transport.write(Uint8Array.of(1))
    usb.dispatchEvent(Object.assign(new Event('disconnect'), { device }))
    await expect(writing).rejects.toMatchObject({ code: 'disconnected' })
    expect(transport.state).toBe('disconnected')
  })

  test('interface held by the operating system', async () => {
    const { device, transport } = createUsb()
    device.claimError = new DOMException('Unable to claim interface.', 'NetworkError')
    await expect(transport.connect()).rejects.toMatchObject({ code: 'interface-busy' })
    expect(device.opened).toBe(false)
  })

  test('identifies the model and closes the device again', async () => {
    const { usb, device } = createUsb()
    Object.assign(usb, { getDevices: async () => [device] })
    const [found] = await listPermittedPrinters(createDefaultRegistry())
    expect(found?.certain).toBe(false)
    const identified = await found?.identify?.(new AbortController().signal)
    expect(identified).toMatchObject({ certain: true, id: found?.id })
    expect(identified?.matches[0]?.driver.id).toBe('phomemo-m220')
    expect(device.calls).toEqual(['configuration 1', 'claim 0', 'control class 0 0'])
    expect(device.transfers).toEqual([])
    expect(device.opened).toBe(false)
  })

  test('a printer that does not tell its model', async () => {
    const { device } = createUsb()
    const usbDevice = device as unknown as USBDevice
    const { signal } = new AbortController()
    device.deviceId = null
    expect(await readUsbModel(usbDevice, signal, 5)).toBeNull()
    expect(device.opened).toBe(false)
    device.controlTransferIn = () => Promise.reject(new DOMException('Failed', 'NetworkError'))
    expect(await readUsbModel(usbDevice, signal)).toBeNull()
    device.claimError = new DOMException('Unable to claim interface.', 'NetworkError')
    await expect(readUsbModel(usbDevice, signal)).rejects.toMatchObject({ code: 'interface-busy' })
    expect(device.opened).toBe(false)
  })

  test('asking for the model leaves an open connection alone', async () => {
    const { device, transport } = createUsb()
    await transport.connect()
    const { signal } = new AbortController()
    expect(await readUsbModel(device as unknown as USBDevice, signal)).toBe('M220')
    expect(device.calls.filter((call) => call.startsWith('claim'))).toHaveLength(1)
    expect(transport.state).toBe('connected')
    expect(device.opened).toBe(true)
  })

  test('model in a device ID', () => {
    expect(parseDeviceIdModel(M220_DEVICE_ID)).toBe('M220')
    expect(parseDeviceIdModel('MANUFACTURER:X; model: M110 ;')).toBe('M110')
    expect(parseDeviceIdModel('MFG:X;MDL:;')).toBeNull()
    expect(parseDeviceIdModel('')).toBeNull()
  })

  test('feature detection and chooser errors', () => {
    setNavigator({})
    expect(() => assertSupported('usb')).toThrow(
      expect.objectContaining({ code: 'insecure-context' }),
    )
    expect(chooserError(new DOMException('User cancelled', 'NotFoundError')).code).toBe(
      'chooser-cancelled',
    )
    expect(chooserError(new DOMException('No gesture', 'SecurityError')).code).toBe(
      'permission-denied',
    )
  })
})
