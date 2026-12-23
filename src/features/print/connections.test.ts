import { describe, expect, test } from 'bun:test'
import {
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
      deviceName: null,
      usbVendorId: null,
      usbProductId: null,
      usbSerialNumber: null,
      roll: null,
      density: null,
      speed: null,
      headAlignment: null,
      offsetXMm: null,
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

function setUp() {
  const server = createServer()
  const permitted: DiscoveredPrinter[] = []
  const choices: (DiscoveredPrinter | PrintError)[] = []
  const requests: unknown[] = []
  const connections = new PrinterConnections({
    registry: createDefaultRegistry(),
    save: server.save,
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
  return { ...server, permitted, choices, requests, connections, linkOf }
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
