import { describe, expect, spyOn, test } from 'bun:test'
import {
  createBitmap,
  createDefaultRegistry,
  type DiscoveredPrinter,
  type PrinterConnection,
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
    const { id, bluetoothId, separate: _separate, roll, ...device } = input
    const existing = rows.find((row) => row.id === id)
    const row: SavedPrinter = {
      id: existing?.id ?? `p${rows.length + 1}`,
      driverConfig: null,
      nameIsAuto: true,
      deviceName: null,
      usbVendorId: null,
      usbProductId: null,
      usbSerialNumber: null,
      roll: roll ?? null,
      density: null,
      speed: null,
      headAlignment: null,
      offsetXMm: null,
      offsetYMm: null,
      ignoreStatus: false,
      bleChunkSize: null,
      bleChunkDelayMs: null,
      copyDelayMs: null,
      finishInterrupted: true,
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

/** What outlives reloading the page. */
const createWorld = () => ({ server: createServer(), openPages: { value: null as string | null } })

function setUp(connectTimeoutMs?: number, last: string | null = null, world = createWorld()) {
  const memory = { last }
  const { server, openPages } = world
  const permitted: DiscoveredPrinter[] = []
  const choices: (DiscoveredPrinter | PrintError)[] = []
  const requests: unknown[] = []
  const connections = new PrinterConnections({
    registry: createDefaultRegistry(),
    save: server.save,
    connectTimeoutMs,
    openPageStorage: {
      load: () => openPages.value,
      save: (value) => void (openPages.value = value),
    },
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
      // What comes with the printer.
      roll: { shape: 'rect', width: 40, height: 30, mediaType: 'gap' },
    })
    expect(connections.getSnapshot().selectedId).toBe(printer.id)
    await Bun.sleep(300)
    expect(linkOf(printer.id)).toMatchObject({ state: 'connected', status: { batteryPercent: 82 } })
  })

  test('asking again corrects an old status', async () => {
    const { connections, linkOf } = setUp()
    const { device, transports } = createDevice('ble-1')
    const { id } = await connections.add(device, { driver: phomemoM220 })
    await Bun.sleep(300)
    // Out of labels for a moment, and never a word about it being over.
    transports[0]?.simulateData(0x1a, 0x06, 0x88)
    expect(linkOf(id)?.status.paperOut).toBe(true)
    let changes = 0
    connections.subscribe(() => changes++)
    connections.refreshStatus()
    await Bun.sleep(300)
    expect(linkOf(id)?.status.paperOut).toBe(false)
    expect(changes).toBe(1)
    connections.refreshStatus()
    await Bun.sleep(300)
    expect(changes).toBe(1)
  })

  test('does not ask in the middle of an interrupted label', async () => {
    const { connections } = setUp()
    const { device, transport } = createPhysical('ble-1')
    const printer = await connections.add(device, { driver: phomemoM220 })
    const connection = await connections.connect(printer)
    await Bun.sleep(300)
    await interrupt(connection, transport)
    await connections.connect(printer)
    const write = spyOn(transport, 'write')
    connections.refreshStatus()
    await Bun.sleep(20)
    expect(write).not.toHaveBeenCalled()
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

/** A real device keeps its state whatever the browser does, so all connections share one transport. */
function createPhysical(id: string, name?: string, usbSerial?: string) {
  const transport = new VirtualTransport({ responsive: false })
  const device: DiscoveredPrinter = {
    ...createDevice(id, name).device,
    ...(usbSerial !== undefined && {
      kind: 'usb' as const,
      usb: { vendorId: 0x0483, productId: 0x5740, serialNumber: usbSerial },
    }),
    createTransport: () => transport,
  }
  return { device, transport }
}

async function interrupt(connection: PrinterConnection, transport: VirtualTransport) {
  const job = connection.print({ bitmap: createBitmap(400, 240) })
  for (let i = 0; i < 1000 && connection.getSnapshot().openPage === null; i++) await Bun.sleep(1)
  transport.simulateDisconnect()
  await job.done
  expect(connection.openPage).not.toBeNull()
}

describe('a label that was interrupted', () => {
  const model = { driver: phomemoM220 }

  test('is known after removing and adding the printer again, until it is completed', async () => {
    const world = createWorld()
    const { connections, linkOf } = setUp(undefined, null, world)
    const { device, transport } = createPhysical('ble-1')
    const printer = await connections.add(device, model)
    await interrupt(await connections.connect(printer), transport)
    expect(linkOf(printer.id)?.unfinished?.progress).toBeNull()
    await connections.forget(printer.id)
    expect(world.openPages.value).not.toBeNull()

    world.server.rows.length = 0
    const again = await connections.add(device, model)
    expect(linkOf(again.id)?.unfinished).not.toBeNull()
    await connections.finishLabel(again.id)
    expect(linkOf(again.id)).toMatchObject({ unfinished: null, error: null })
    expect(world.openPages.value).toBeNull()
  }, 20_000)

  test('is known after reloading the page, also under the new Bluetooth id', async () => {
    const world = createWorld()
    const before = setUp(undefined, null, world)
    const { device, transport } = createPhysical('ble-1')
    const printer = await before.connections.add(device, model)
    await interrupt(await before.connections.connect(printer), transport)

    const after = setUp(undefined, null, world)
    after.choices.push({ ...device, id: 'ble-2' })
    const connection = await after.connections.connect(printer)
    expect(connection.openPage).toMatchObject({ blockBytes: 72 * 240 })
    expect(after.linkOf(printer.id)?.unfinished?.estimateMs).toBeDefined()
    await connection.finishOpenPage({ graceMs: 20 })
    expect(world.openPages.value).toBeNull()
  })

  test('does not touch another printer of the same model', async () => {
    for (const [first, second] of [
      [createPhysical('ble-1', 'Q199E1111111'), createPhysical('ble-2', 'Q199E2222222')],
      [createPhysical('u1', 'M220', 'SERIAL-A'), createPhysical('u2', 'M220', 'SERIAL-B')],
    ] as const) {
      const world = createWorld()
      const { connections, linkOf } = setUp(undefined, null, world)
      const a = await connections.add(first.device, model)
      await interrupt(await connections.connect(a), first.transport)
      const b = await connections.add(second.device, model)
      expect(linkOf(b.id)?.unfinished).toBeNull()
      expect(linkOf(a.id)?.unfinished).not.toBeNull()
      await connections.forget(a.id)
      await connections.forget(b.id)
      await connections.add(second.device, model)
      expect(world.openPages.value).toContain('blockBytes')
      expect([...connections.getSnapshot().links.values()].some((link) => link.unfinished)).toBe(
        false,
      )
    }
  })

  test('printers with the serial number all M220s share: only as long as the other is saved', async () => {
    const world = createWorld()
    const { connections, linkOf } = setUp(undefined, null, world)
    const [first, second] = [
      createPhysical('u1', 'M220', '1234567890ABCDEF'),
      createPhysical('u2', 'M220', '1234567890ABCDEF'),
    ]
    const a = await connections.add(first.device, model)
    await interrupt(await connections.connect(a), first.transport)
    const b = await connections.add(second.device, model, { separate: true })
    expect(linkOf(b.id)?.unfinished).toBeNull()
    await connections.forget(b.id)
    // Known limit: after this nothing tells the two apart, and completing is the harmless mistake.
    await connections.forget(a.id)
    const c = await connections.add(second.device, model)
    expect(linkOf(c.id)?.unfinished).not.toBeNull()
  })

  test('virtual printer: the mark follows the decoder, so it does not outlive the page', async () => {
    const world = createWorld()
    const { connections, linkOf } = setUp(undefined, null, world)
    const printer = await connections.addVirtual('Virtual')
    const connection = await connections.connect(printer)
    await interrupt(connection, connections.virtualTransport)
    expect(world.openPages.value).toBeNull()
    await connections.forget(printer.id)
    world.server.rows.length = 0
    const again = await connections.addVirtual('Virtual')
    expect(linkOf(again.id)?.unfinished).not.toBeNull()

    const after = setUp(undefined, null, world)
    await after.connections.connect(again)
    expect(after.linkOf(again.id)?.unfinished).toBeNull()
  })

  test('turned off: is forgotten, also in the storage', async () => {
    const world = createWorld()
    const { connections, linkOf } = setUp(undefined, null, world)
    const { device, transport } = createPhysical('ble-1')
    const printer = await connections.add(device, model)
    await interrupt(await connections.connect(printer), transport)
    const changed = { ...printer, finishInterrupted: false }
    connections.applyTuning(changed)
    expect(linkOf(printer.id)?.unfinished).toBeNull()
    await connections.connect(changed)
    expect(world.openPages.value).toBeNull()
  })

  test('something unreadable in the storage is ignored', async () => {
    const world = createWorld()
    world.openPages.value = '[{"page":1}]'
    const { connections, linkOf } = setUp(undefined, null, world)
    const printer = await connections.add(createPhysical('ble-1').device, model)
    expect(linkOf(printer.id)?.unfinished).toBeNull()
  })
})
