import { describe, expect, test } from 'bun:test'
import {
  createBitmap,
  createDefaultRegistry,
  type DiscoveredPrinter,
  phomemoM220,
  PrintError,
  virtualPrinter,
  VirtualTransport,
} from '@/lib/printing'
import { PrinterConnections, type PrinterInput, type SavedPrinter } from './connections'

/** Behaves like `printers.upsert`, as far as it matters here. */
function createServer() {
  const rows: SavedPrinter[] = []
  const save = async (input: PrinterInput): Promise<SavedPrinter> => {
    const { id, bluetoothId, separate: _separate, ...device } = input
    const existing = rows.find((row) => row.id === id)
    const row: SavedPrinter = {
      id: existing?.id ?? `p${rows.length + 1}`,
      driverConfig: null,
      nameIsAuto: true,
      deviceName: null,
      usbVendorId: null,
      usbProductId: null,
      usbSerialNumber: null,
      roll: null,
      density: null,
      speed: null,
      headAlignment: null,
      offsetXMm: null,
      ignoreStatus: false,
      bleChunkSize: null,
      bleChunkDelayMs: null,
      copyDelayMs: null,
      isDefault: rows.length === 0,
      createdAt: 0,
      lastConnectedAt: 1,
      ...existing,
      ...Object.fromEntries(Object.entries(device).filter(([, value]) => value !== undefined)),
      name: existing?.name ?? device.name,
      driverId: device.driverId,
      transport: device.transport,
      bluetoothIds: [
        ...new Set([...(bluetoothId ? [bluetoothId] : []), ...(existing?.bluetoothIds ?? [])]),
      ],
    }
    if (existing) rows[rows.indexOf(existing)] = row
    else rows.push(row)
    return row
  }
  return { rows, save }
}

/** A Bluetooth printer whose transport is simulated. */
function createDevice(id: string, name = 'Q199E1234567') {
  const transports: VirtualTransport[] = []
  const device: DiscoveredPrinter = {
    kind: 'bluetooth',
    id,
    name,
    matches: [],
    certain: false,
    usb: null,
    createTransport: () => {
      const transport = new VirtualTransport()
      transports.push(transport)
      return transport
    },
  }
  return { device, transports }
}

/** Never answers, but gives up when told to, like the Bluetooth one. */
class SilentTransport extends VirtualTransport {
  answers = false
  attempts = 0

  protected override async open(): Promise<void> {
    this.attempts++
    if (this.answers) return super.open()
    const { signal } = this.link
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new PrintError('aborted', 'Closed')))
      this.giveUp = () => reject(new PrintError('aborted', 'Given up'))
    })
  }

  giveUp = () => {}

  override async connect(options: { signal?: AbortSignal } = {}): Promise<void> {
    options.signal?.addEventListener('abort', () => this.giveUp())
    return super.connect(options)
  }
}

function setUp(connectTimeoutMs?: number, last: string | null = null) {
  const memory = { last }
  const server = createServer()
  const permitted: DiscoveredPrinter[] = []
  const choices: (DiscoveredPrinter | PrintError)[] = []
  const requests: unknown[] = []
  const connections = new PrinterConnections({
    registry: createDefaultRegistry(),
    save: server.save,
    connectTimeoutMs,
    memory: { load: () => memory.last, save: (id) => void (memory.last = id) },
    listPermitted: async () => permitted,
    request: async (kind, options) => {
      requests.push([kind, options])
      const choice = choices.shift()
      if (!choice || choice instanceof PrintError)
        throw choice ?? new PrintError('chooser-cancelled', 'Closed')
      return choice
    },
  })
  const linkOf = (id: string) => connections.getSnapshot().links.get(id)
  return { ...server, memory, permitted, choices, requests, connections, linkOf }
}

describe('printer connections', () => {
  test('adds a printer, saves it and follows its status', async () => {
    const { connections, rows, linkOf } = setUp()
    const { device } = createDevice('ble-1')
    const printer = await connections.add(device, { driver: phomemoM220 })
    expect(rows).toHaveLength(1)
    expect(printer).toMatchObject({
      driverId: 'phomemo-m220',
      name: 'Phomemo M220',
      deviceName: 'Q199E1234567',
      bluetoothIds: ['ble-1'],
    })
    expect(connections.getSnapshot().selectedId).toBe(printer.id)
    await Bun.sleep(300)
    expect(linkOf(printer.id)).toMatchObject({ state: 'connected', status: { batteryPercent: 82 } })
  })

  test('connects to the same device again without a chooser', async () => {
    const { connections, requests, linkOf } = setUp()
    const { device, transports } = createDevice('ble-1')
    const printer = await connections.add(device, { driver: phomemoM220 })
    transports[0]?.simulateDisconnect()
    expect(linkOf(printer.id)).toMatchObject({ state: 'disconnected', lost: true })
    await connections.connect(printer)
    expect(linkOf(printer.id)).toMatchObject({ state: 'connected', lost: false })
    expect(requests).toEqual([])
  })

  test('after a reload: uses a permitted device, silently', async () => {
    const { connections, permitted, save, requests } = setUp()
    const printer = await save({
      driverId: 'phomemo-m220',
      transport: 'bluetooth',
      name: 'A',
      bluetoothId: 'ble-1',
    })
    await expect(connections.connect(printer, { silent: true })).rejects.toMatchObject({
      code: 'aborted',
    })
    expect(connections.getSnapshot().links.get(printer.id)?.error).toBeUndefined()
    permitted.push(createDevice('ble-1').device)
    await connections.connect(printer, { silent: true })
    expect(connections.getSnapshot()).toMatchObject({ selectedId: null })
    expect(requests).toEqual([])
  })

  test('after a reload: asks for exactly this printer and learns its new id', async () => {
    const { connections, choices, save, rows, requests, linkOf } = setUp()
    const printer = await save({
      driverId: 'phomemo-m220',
      transport: 'bluetooth',
      name: 'Kitchen',
      deviceName: 'Q199E1234567',
      bluetoothId: 'old',
    })
    await expect(connections.connect(printer)).rejects.toMatchObject({ code: 'chooser-cancelled' })
    expect(linkOf(printer.id)?.error ?? null).toBeNull()
    choices.push(createDevice('other', 'M110').device)
    await expect(connections.connect(printer)).rejects.toMatchObject({ code: 'different-device' })
    expect(linkOf(printer.id)?.error?.code).toBe('different-device')
    choices.push(createDevice('new').device)
    await connections.connect(printer)
    expect(requests.at(-1)).toEqual(['bluetooth', { name: 'Q199E1234567' }])
    expect(rows[0]).toMatchObject({ name: 'Kitchen', bluetoothIds: ['new', 'old'] })
    expect(linkOf(printer.id)?.error).toBeNull()
  })

  test('remembers the printer used last until it is removed', async () => {
    const { connections, memory, save } = setUp(undefined, 'p9')
    expect(connections.getSnapshot().selectedId).toBe('p9')
    const first = await connections.add(createDevice('a').device, { driver: phomemoM220 })
    const second = await save({ driverId: 'phomemo-m220', transport: 'bluetooth', name: 'B' })
    expect(memory.last).toBe(first.id)
    await connections.connect(second, { device: createDevice('b').device })
    expect(memory.last).toBe(second.id)
    await connections.forget(second.id)
    expect(memory.last).toBeNull()
  })

  test('several clicks share one attempt', async () => {
    const { connections, permitted, save } = setUp()
    const { device, transports } = createDevice('ble-1')
    permitted.push(device)
    const printer = await save({
      driverId: 'phomemo-m220',
      transport: 'bluetooth',
      name: 'A',
      bluetoothId: 'ble-1',
    })
    const [first, second] = await Promise.all([
      connections.connect(printer),
      connections.connect(printer),
    ])
    expect(first).toBe(second)
    expect(transports).toHaveLength(1)
  })

  test('a corrected model takes over the open connection', async () => {
    const { connections, linkOf } = setUp()
    const { device } = createDevice('ble-1')
    const printer = await connections.add(device, { driver: phomemoM220 })
    const changed = { ...printer, driverId: 'phomemo-m110' }
    await connections.applyModel(changed)
    expect(linkOf(printer.id)?.state).toBe('connected')
    expect((await connections.connect(changed)).driver.id).toBe('phomemo-m110')
  })

  test('the virtual printer is saved and connects by itself', async () => {
    const { connections, linkOf } = setUp()
    const printer = await connections.addVirtual('Test')
    expect(printer).toMatchObject({
      transport: 'virtual',
      driverId: virtualPrinter.id,
      name: 'Test',
    })
    await connections.disconnect(printer.id)
    expect(linkOf(printer.id)).toMatchObject({ state: 'disconnected', lost: false })
    await connections.connect(printer, { silent: true })
    expect(linkOf(printer.id)?.state).toBe('connected')
    await connections.forget(printer.id)
    expect(connections.getSnapshot()).toMatchObject({ selectedId: null })
    expect(connections.virtualTransport.state).toBe('disconnected')
  })

  test('nothing stays connected if the printer cannot be saved', async () => {
    const { device, transports } = createDevice('ble-1')
    const connections = new PrinterConnections({
      registry: createDefaultRegistry(),
      save: () => Promise.reject(new Error('Server unreachable')),
      listPermitted: async () => [],
      request: () => Promise.reject(new Error('Unused')),
    })
    await expect(connections.add(device, { driver: phomemoM220 })).rejects.toThrow('unreachable')
    expect(transports[0]?.state).toBe('disconnected')
  })

  test('a model this version does not know', async () => {
    const { connections, save } = setUp()
    const printer = await save({ driverId: 'acme-1', transport: 'bluetooth', name: 'A' })
    expect(connections.getDriver(printer)).toBeNull()
    await expect(connections.connect(printer)).rejects.toMatchObject({
      code: 'no-compatible-interface',
    })
  })
})

async function setUpSilent(connectTimeoutMs?: number) {
  const setup = setUp(connectTimeoutMs)
  const transport = new SilentTransport()
  const device = { ...createDevice('ble-1').device, createTransport: () => transport }
  setup.permitted.push(device)
  const printer = await setup.save({
    driverId: 'phomemo-m220',
    transport: 'bluetooth',
    name: 'A',
    bluetoothId: 'ble-1',
  })
  return { ...setup, transport, device, printer }
}

describe('connecting to a printer that does not answer', () => {
  test('gives up after a while', async () => {
    const { connections, printer, linkOf, device } = await setUpSilent(40)
    await expect(connections.connect(printer)).rejects.toMatchObject({ code: 'connect-failed' })
    expect(linkOf(printer.id)).toMatchObject({
      state: 'disconnected',
      error: { code: 'connect-failed' },
    })
    await expect(connections.add(device, { driver: phomemoM220 })).rejects.toMatchObject({
      code: 'connect-failed',
    })
  })

  test('can be cancelled, without an error', async () => {
    const { connections, printer, linkOf } = await setUpSilent()
    const connecting = connections.connect(printer)
    await Bun.sleep(5)
    expect(linkOf(printer.id)?.state).toBe('connecting')
    connections.cancelConnect(printer.id)
    await expect(connecting).rejects.toMatchObject({ code: 'aborted' })
    expect(linkOf(printer.id) ?? { state: 'disconnected', error: null }).toMatchObject({
      state: 'disconnected',
      error: null,
    })
  })

  test('one of two callers gives up: the attempt goes on for the other one', async () => {
    const { connections, printer, transport } = await setUpSilent()
    const [first, second] = [new AbortController(), new AbortController()]
    const a = connections.connect(printer, { signal: first.signal })
    const b = connections.connect(printer, { signal: second.signal })
    await Bun.sleep(5)
    first.abort()
    await expect(a).rejects.toMatchObject({ code: 'aborted' })
    await Bun.sleep(5)
    expect(transport.state).toBe('connecting')
    second.abort()
    await expect(b).rejects.toMatchObject({ code: 'aborted' })
    await Bun.sleep(5)
    expect(transport.state).toBe('disconnected')
  })

  test('a new click after giving up starts anew', async () => {
    const { connections, printer, transport } = await setUpSilent()
    const controller = new AbortController()
    const first = connections.connect(printer, controller)
    await Bun.sleep(5)
    controller.abort()
    transport.answers = true
    await connections.connect(printer)
    await expect(first).rejects.toMatchObject({ code: 'aborted' })
    expect([transport.state, transport.attempts]).toEqual(['connected', 2])
  })

  test('a click does not share the fate of the silent attempt at the start', async () => {
    const { connections, printer, transport, linkOf } = await setUpSilent()
    const silent = connections.connect(printer, { silent: true })
    const outcome = silent.catch((error: unknown) => error)
    await Bun.sleep(5)
    transport.answers = true
    const connection = await connections.connect(printer)
    expect(await outcome).toMatchObject({ code: 'aborted' })
    expect(connection.getSnapshot().state).toBe('connected')
    expect(connections.getSnapshot().selectedId).toBe(printer.id)
    expect(linkOf(printer.id)?.error).toBeNull()
  })

  test('a click may open the chooser although a silent attempt is still looking', async () => {
    const { connections, printer, permitted, choices, requests } = await setUpSilent()
    permitted.length = 0
    const silent = connections.connect(printer, { silent: true })
    choices.push(createDevice('ble-1').device)
    await connections.connect(printer)
    await expect(silent).rejects.toMatchObject({ code: 'aborted' })
    expect(requests).toHaveLength(1)
  })

  test('a device the user has just chosen wins over a running attempt', async () => {
    const { connections, printer, transport } = await setUpSilent()
    const running = connections.connect(printer)
    await Bun.sleep(5)
    const { device, transports } = createDevice('ble-2')
    const [connection] = await Promise.all([
      connections.connect(printer, { device }),
      expect(running).rejects.toMatchObject({ code: 'aborted' }),
    ])
    expect(connection.transport).toBe(transports[0] as never)
    expect(transport.state).toBe('disconnected')
  })
})

test('a changed model does not cut off the label that is being printed', async () => {
  const { connections } = setUp()
  const { device, transports } = createDevice('ble-1')
  const printer = await connections.add(device, { driver: phomemoM220 })
  const connection = await connections.connect(printer)
  const job = connection.print({ bitmap: createBitmap(100, 100) })
  const changed = { ...printer, driverId: 'phomemo-m110' }
  await connections.applyModel(changed)
  expect((await job.done).outcome).toBe('completed')
  expect(transports).toHaveLength(1)
  expect((await connections.connect(changed)).driver.id).toBe('phomemo-m110')
})

test('the pacing set for a printer applies to an open connection', async () => {
  const { connections } = setUp()
  const { device } = createDevice('ble-1')
  const printer = await connections.add(device, { driver: phomemoM220 })
  const { transport } = await connections.connect({ ...printer, bleChunkDelayMs: 40 })
  expect(transport.estimateTransferMs(1024 * 10)).toBe(400)
  await connections.connect({ ...printer, bleChunkDelayMs: 40, bleChunkSize: 512 })
  expect(transport.estimateTransferMs(1024 * 10)).toBe(800)
  await connections.connect(printer)
  expect(transport.estimateTransferMs(1024 * 10)).toBe(0)
})
