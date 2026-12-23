import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server'
import {
  type BluetoothChooserOptions,
  type DiscoveredPrinter,
  type DriverConfig,
  type DriverRegistry,
  type PrinterDriver,
  PrinterConnection,
  type PrinterStatus,
  PrintError,
  toPrintError,
  type TransportState,
  VirtualTransport,
} from '@/lib/printing'
import type { AppRouter } from '@/server/trpc/router'

export type SavedPrinter = inferRouterOutputs<AppRouter>['printers']['list'][number]
export type PrinterInput = inferRouterInputs<AppRouter>['printers']['upsert']

/** The live side of a saved printer. */
export interface PrinterLink {
  state: TransportState
  /** The connection broke, as opposed to being closed or never opened. */
  lost: boolean
  status: PrinterStatus
  /** Why the last attempt to connect failed. */
  error: PrintError | null
}

export interface ConnectionsSnapshot {
  /** By id of the saved printer. */
  links: ReadonlyMap<string, PrinterLink>
  /** Chosen since the page was opened; before that, the default printer is the active one. */
  selectedId: string | null
}

export interface ConnectionsOptions {
  registry: DriverRegistry
  /** Remembers a successful connection. */
  save: (input: PrinterInput) => Promise<SavedPrinter>
  listPermitted: () => Promise<DiscoveredPrinter[]>
  /** Opens the browser's chooser. */
  request: (
    kind: DiscoveredPrinter['kind'],
    options: BluetoothChooserOptions,
  ) => Promise<DiscoveredPrinter>
  virtualTransport?: VirtualTransport
}

export interface ConnectOptions {
  /** Never open a chooser; for attempts that no click started. */
  silent?: boolean
  signal?: AbortSignal
  /** The device, if the user has just chosen it. */
  device?: DiscoveredPrinter
}

interface Entry {
  connection: PrinterConnection
  driverKey: string
  device: DiscoveredPrinter | null
}

export const OFFLINE_LINK: PrinterLink = {
  state: 'disconnected',
  lost: false,
  status: {},
  error: null,
}

const getDriverKey = (printer: Pick<SavedPrinter, 'driverId' | 'driverConfig'>) =>
  JSON.stringify([printer.driverId, printer.driverConfig])

export function isSameDevice(printer: SavedPrinter, device: DiscoveredPrinter): boolean {
  if (printer.transport !== device.kind) return false
  if (device.kind === 'bluetooth') return printer.bluetoothIds.includes(device.id)
  return (
    printer.usbVendorId === device.usb?.vendorId &&
    printer.usbProductId === device.usb.productId &&
    printer.usbSerialNumber === device.usb.serialNumber
  )
}

function describeDevice(device: DiscoveredPrinter): Partial<PrinterInput> {
  return device.kind === 'bluetooth'
    ? { bluetoothId: device.id, ...(device.name && { deviceName: device.name }) }
    : {
        deviceName: device.name || null,
        usbVendorId: device.usb?.vendorId,
        usbProductId: device.usb?.productId,
        usbSerialNumber: device.usb?.serialNumber,
      }
}

/**
 * The open connections of this browser tab. Which printers exist and how they are set up is on the
 * server; this only knows them by id. Fits `useSyncExternalStore`.
 */
export class PrinterConnections {
  readonly virtualTransport: VirtualTransport
  readonly #options: ConnectionsOptions
  readonly #entries = new Map<string, Entry>()
  readonly #attempts = new Map<string, Promise<PrinterConnection>>()
  readonly #errors = new Map<string, PrintError>()
  readonly #listeners = new Set<() => void>()
  #snapshot: ConnectionsSnapshot = { links: new Map(), selectedId: null }

  constructor(options: ConnectionsOptions) {
    this.#options = options
    this.virtualTransport = options.virtualTransport ?? new VirtualTransport()
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): ConnectionsSnapshot => this.#snapshot

  getDriver(printer: Pick<SavedPrinter, 'driverId' | 'driverConfig'>): PrinterDriver | null {
    if (!printer.driverId) return null
    try {
      const config = printer.driverConfig ?? undefined
      return this.#options.registry.get(printer.driverId, config) ?? null
    } catch {
      // A stored configuration this version does not accept.
      return this.#options.registry.get(printer.driverId) ?? null
    }
  }

  /** Makes a printer the one the app prints to, until the page is closed. */
  select(id: string): void {
    this.#update({ selectedId: id })
  }

  /**
   * Connects to a saved printer, if necessary with the browser's chooser; call it from a click
   * handler unless `silent`. Rejects with a PrintError. Does nothing if it is connected already.
   */
  connect(printer: SavedPrinter, options: ConnectOptions = {}): Promise<PrinterConnection> {
    const running = this.#attempts.get(printer.id)
    if (running) return running
    const current = this.#entries.get(printer.id)
    if (
      current?.connection.getSnapshot().state === 'connected' &&
      current.driverKey === getDriverKey(printer)
    ) {
      if (!options.silent) this.select(printer.id)
      return Promise.resolve(current.connection)
    }
    this.#errors.delete(printer.id)
    const attempt = this.#connect(printer, options)
      .catch((cause: unknown) => {
        const error = toPrintError(cause, 'connect-failed')
        if (!options.silent && error.code !== 'chooser-cancelled' && error.code !== 'aborted')
          this.#errors.set(printer.id, error)
        throw error
      })
      .finally(() => {
        this.#attempts.delete(printer.id)
        this.#update()
      })
    this.#attempts.set(printer.id, attempt)
    this.#update()
    return attempt
  }

  async #connect(printer: SavedPrinter, options: ConnectOptions): Promise<PrinterConnection> {
    const driver = this.getDriver(printer)
    if (!driver) throw new PrintError('no-compatible-interface', `No driver ${printer.driverId}`)
    const { connection, device } = await this.#prepareEntry(printer, driver, options)
    await connection.connect({ signal: options.signal })
    if (!options.silent) this.select(printer.id)
    // Printing works without this, for example while the server is unreachable.
    await this.#options
      .save({
        id: printer.id,
        driverId: printer.driverId,
        transport: printer.transport,
        name: printer.name,
        ...(device && describeDevice(device)),
      })
      .catch(() => undefined)
    return connection
  }

  async #prepareEntry(
    printer: SavedPrinter,
    driver: PrinterDriver,
    options: ConnectOptions,
  ): Promise<Entry> {
    const known = this.#entries.get(printer.id)
    const isVirtual = printer.transport === 'virtual'
    // A USB device is a new object after it was unplugged, so it always has to be looked up.
    const isReusable = isVirtual || printer.transport === 'bluetooth'
    if (known && isReusable && !options.device && known.driverKey === getDriverKey(printer))
      return known
    const reusableDevice = isReusable ? known?.device : null
    const device = isVirtual
      ? null
      : (options.device ?? reusableDevice ?? (await this.#findDevice(printer, options)))
    const transport = device?.createTransport(driver) ?? this.virtualTransport
    await known?.connection.disconnect()
    const connection = new PrinterConnection(transport, driver)
    return this.#adopt(printer, { connection, device })
  }

  async #findDevice(
    printer: SavedPrinter,
    { silent = false }: ConnectOptions,
  ): Promise<DiscoveredPrinter> {
    if (printer.transport !== 'bluetooth' && printer.transport !== 'usb')
      throw new PrintError('no-compatible-interface', `${printer.transport} has no connection`)
    const permitted = (await this.#options.listPermitted()).find((device) =>
      isSameDevice(printer, device),
    )
    if (permitted) return permitted
    if (silent) throw new PrintError('aborted', 'Needs the chooser')
    // The browser remembers USB devices with a serial number, so this one is not plugged in.
    if (printer.usbSerialNumber && this.#entries.has(printer.id))
      throw new PrintError('connect-failed', 'The USB device is not plugged in')
    const name = (printer.transport === 'bluetooth' && printer.deviceName) || undefined
    const chosen = await this.#options.request(printer.transport, { name })
    const isExpected =
      isSameDevice(printer, chosen) ||
      // Every browser has its own Bluetooth ids.
      (chosen.kind === 'bluetooth' && (!name || chosen.name === name))
    if (!isExpected) throw new PrintError('different-device', `"${chosen.name}" is another device`)
    return chosen
  }

  /** Connects to a device that is not saved yet and saves it. */
  async add(
    device: DiscoveredPrinter,
    model: { driver: PrinterDriver; config?: DriverConfig },
  ): Promise<SavedPrinter> {
    const { driver, config = null } = model
    const connection = new PrinterConnection(device.createTransport(driver), driver)
    await connection.connect()
    return this.#saveNew({ connection, device }, driver, {
      driverConfig: config,
      transport: device.kind,
      ...describeDevice(device),
    })
  }

  async addVirtual(name: string): Promise<SavedPrinter> {
    const driver = this.getDriver({ driverId: 'virtual', driverConfig: null })
    if (!driver) throw new Error('No virtual printer')
    // Its only transport may already belong to a connection.
    await this.virtualTransport.disconnect()
    const connection = new PrinterConnection(this.virtualTransport, driver)
    await connection.connect()
    return this.#saveNew({ connection, device: null }, driver, { transport: 'virtual', name })
  }

  async #saveNew(
    link: Pick<Entry, 'connection' | 'device'>,
    driver: PrinterDriver,
    input: Partial<PrinterInput> & Pick<PrinterInput, 'transport'>,
  ): Promise<SavedPrinter> {
    let printer: SavedPrinter
    try {
      printer = await this.#options.save({ driverId: driver.id, name: driver.name, ...input })
    } catch (error) {
      await link.connection.disconnect()
      throw error
    }
    this.#adopt(printer, link)
    this.#errors.delete(printer.id)
    this.select(printer.id)
    return printer
  }

  /** Call after the model of a printer was changed. Connects again if it was connected. */
  async applyModel(printer: SavedPrinter): Promise<void> {
    const entry = this.#entries.get(printer.id)
    if (!entry || entry.driverKey === getDriverKey(printer)) return
    const wasConnected = entry.connection.getSnapshot().state === 'connected'
    await entry.connection.disconnect()
    if (wasConnected) await this.connect(printer, { silent: true })
  }

  async disconnect(id: string): Promise<void> {
    await this.#entries.get(id)?.connection.disconnect()
  }

  /** Drops everything known about a printer that was removed. */
  async forget(id: string): Promise<void> {
    const entry = this.#entries.get(id)
    this.#entries.delete(id)
    this.#errors.delete(id)
    this.#update(this.#snapshot.selectedId === id ? { selectedId: null } : {})
    await entry?.connection.disconnect()
  }

  #adopt(printer: SavedPrinter, link: Pick<Entry, 'connection' | 'device'>): Entry {
    const entry: Entry = { ...link, driverKey: getDriverKey(printer) }
    this.#entries.set(printer.id, entry)
    entry.connection.subscribe(() => {
      if (this.#entries.get(printer.id) === entry) this.#update()
    })
    return entry
  }

  #update(change: { selectedId?: string | null } = {}): void {
    const ids = new Set([...this.#entries.keys(), ...this.#attempts.keys(), ...this.#errors.keys()])
    const links = new Map<string, PrinterLink>()
    for (const id of ids) {
      const { state, lost, status } =
        this.#entries.get(id)?.connection.getSnapshot() ?? OFFLINE_LINK
      links.set(id, {
        // Also while the chooser is open or the browser is asked for permitted devices.
        state: this.#attempts.has(id) && state === 'disconnected' ? 'connecting' : state,
        lost,
        status,
        error: this.#errors.get(id) ?? null,
      })
    }
    this.#snapshot = { ...this.#snapshot, ...change, links }
    for (const listener of this.#listeners) listener()
  }
}
