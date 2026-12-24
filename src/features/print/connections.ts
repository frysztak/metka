import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server'
import {
  type BluetoothChooserOptions,
  type DiscoveredPrinter,
  type DriverConfig,
  type DriverRegistry,
  type OpenPage,
  type PrinterDriver,
  PrinterConnection,
  type PrinterStatus,
  PrintError,
  startTimer,
  toPrintError,
  type TransportState,
  VirtualTransport,
  withAbort,
} from '@/lib/printing'
import type { AppRouter } from '@/server/trpc/router'
import { OpenPages, type OpenPageStorage } from './open-pages'
import { rollFromSize } from './rolls'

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
  /** A label was interrupted, and the printer may still wait for the rest of it. */
  unfinished: UnfinishedLabel | null
}

export interface UnfinishedLabel {
  /** How long completing it takes. */
  estimateMs: number
  /** From 0 to 1 while that is happening. */
  progress: number | null
}

export interface ConnectionsSnapshot {
  /** By id of the saved printer. */
  links: ReadonlyMap<string, PrinterLink>
  /**
   * Used or chosen last in this browser. Not on the server, because another device may well have another
   * printer within reach. The default printer is only for browsers that have not used any.
   */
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
  /** Where the printer used last in this browser is remembered. */
  memory?: { load: () => string | null; save: (id: string | null) => void }
  /** Where printers with an interrupted label are remembered. */
  openPageStorage?: OpenPageStorage
  /** How long connecting may take, not counting the chooser. */
  connectTimeoutMs?: number
}

/** A printer that is on answers within a few seconds, even if the first attempts fail. */
const CONNECT_TIMEOUT_MS = 25_000

export interface ConnectOptions {
  /** Never open a chooser; for attempts that no click started. */
  silent?: boolean
  signal?: AbortSignal
  /** The device, if the user has just chosen it. */
  device?: DiscoveredPrinter
}

interface Attempt {
  promise: Promise<PrinterConnection>
  controller: AbortController
  silent: boolean
  driverKey: string
  /** Callers that have not given up. */
  waiting: number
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
  unfinished: null,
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

function applyTuning(connection: PrinterConnection, printer: SavedPrinter): void {
  connection.setFinishesInterrupted(printer.finishInterrupted)
  if (printer.transport !== 'bluetooth') return
  connection.transport.setPacing({
    chunkSize: printer.bleChunkSize ?? undefined,
    chunkDelayMs: printer.bleChunkDelayMs ?? undefined,
  })
}

/** Not the label that is being printed. */
function getUnfinished(connection: PrinterConnection): UnfinishedLabel | null {
  const { openPage, finishing } = connection.getSnapshot()
  if (!openPage || !connection.finishesInterrupted) return null
  if (connection.isPrinting && finishing === null) return null
  return { estimateMs: connection.finishEstimateMs, progress: finishing }
}

/**
 * The open connections of this browser tab. Which printers exist and how they are set up is on the
 * server; this only knows them by id. Fits `useSyncExternalStore`.
 */
export class PrinterConnections {
  readonly virtualTransport: VirtualTransport
  readonly #options: ConnectionsOptions
  readonly #entries = new Map<string, Entry>()
  readonly #attempts = new Map<string, Attempt>()
  readonly #errors = new Map<string, PrintError>()
  readonly #listeners = new Set<() => void>()
  readonly #openPages: OpenPages
  #snapshot: ConnectionsSnapshot = { links: new Map(), selectedId: null }

  constructor(options: ConnectionsOptions) {
    this.#options = options
    this.#openPages = new OpenPages(options.openPageStorage)
    this.virtualTransport = options.virtualTransport ?? new VirtualTransport()
    this.#snapshot = { links: new Map(), selectedId: options.memory?.load() ?? null }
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

  /** Makes a printer the one the app prints to, also after opening the app again. */
  select(id: string): void {
    this.#options.memory?.save(id)
    this.#update({ selectedId: id })
  }

  /**
   * Connects to a saved printer, if necessary with the browser's chooser; call it from a click
   * handler unless `silent`. Rejects with a PrintError. Does nothing if it is connected already.
   * Several calls share one attempt, which ends when all of their signals are aborted. A click does not
   * share a silent one: that may give up early and never opens the chooser.
   */
  connect(printer: SavedPrinter, options: ConnectOptions = {}): Promise<PrinterConnection> {
    const { silent = false, signal, device } = options
    const driverKey = getDriverKey(printer)
    const running = this.#attempts.get(printer.id)
    if (
      running &&
      !running.controller.signal.aborted &&
      !device &&
      running.driverKey === driverKey &&
      (silent || !running.silent)
    )
      return this.#join(running, signal)
    const current = this.#entries.get(printer.id)
    if (
      !running &&
      current?.connection.getSnapshot().state === 'connected' &&
      current.driverKey === driverKey
    ) {
      applyTuning(current.connection, printer)
      if (!silent) this.select(printer.id)
      return Promise.resolve(current.connection)
    }
    this.#errors.delete(printer.id)
    const controller = new AbortController()
    running?.controller.abort()
    const cleanedUp = running?.promise.then(
      () => undefined,
      () => undefined,
    )
    const promise = this.#connect(printer, { ...options, signal: controller.signal }, cleanedUp)
      .catch((cause: unknown) => {
        const error = toPrintError(cause, 'connect-failed')
        if (!silent && error.code !== 'chooser-cancelled' && error.code !== 'aborted')
          this.#errors.set(printer.id, error)
        throw error
      })
      .finally(() => {
        if (this.#attempts.get(printer.id) === attempt) this.#attempts.delete(printer.id)
        this.#update()
      })
    const attempt: Attempt = { promise, controller, silent, driverKey, waiting: 0 }
    this.#attempts.set(printer.id, attempt)
    this.#update()
    return this.#join(attempt, signal)
  }

  /** Ends an attempt to connect, whoever started it. */
  cancelConnect(id: string): void {
    this.#attempts.get(id)?.controller.abort()
  }

  #join(attempt: Attempt, signal: AbortSignal | undefined): Promise<PrinterConnection> {
    attempt.waiting++
    if (!signal) return attempt.promise
    const leave = () => {
      if (--attempt.waiting === 0) attempt.controller.abort()
    }
    const stopListening = () => signal.removeEventListener('abort', leave)
    if (signal.aborted) leave()
    else signal.addEventListener('abort', leave, { once: true })
    attempt.promise.then(stopListening, stopListening)
    return withAbort(attempt.promise, signal)
  }

  async #openLink(connection: PrinterConnection, signal: AbortSignal | undefined): Promise<void> {
    const timeout = new AbortController()
    const ms = this.#options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS
    const stopTimer = startTimer(ms, () => timeout.abort())
    try {
      const signals = signal ? [signal, timeout.signal] : [timeout.signal]
      await connection.connect({ signal: AbortSignal.any(signals) })
    } catch (error) {
      if (!timeout.signal.aborted || signal?.aborted) throw error
      throw new PrintError('connect-failed', 'The printer did not answer in time', { cause: error })
    } finally {
      stopTimer()
    }
  }

  async #connect(
    printer: SavedPrinter,
    options: ConnectOptions & { signal: AbortSignal },
    cleanedUp: Promise<void> | undefined,
  ): Promise<PrinterConnection> {
    if (cleanedUp) await cleanedUp
    const driver = this.getDriver(printer)
    if (!driver) throw new PrintError('no-compatible-interface', `No driver ${printer.driverId}`)
    const { connection, device } = await this.#prepareEntry(printer, driver, options)
    applyTuning(connection, printer)
    await this.#openLink(connection, options.signal)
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
    options: ConnectOptions & { signal: AbortSignal },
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
    const openPage = this.#openPages.find(printer.id, device)
    if (openPage) connection.restoreOpenPage(openPage)
    return this.#adopt(printer, { connection, device })
  }

  async #findDevice(
    printer: SavedPrinter,
    { silent = false, signal }: ConnectOptions & { signal: AbortSignal },
  ): Promise<DiscoveredPrinter> {
    if (printer.transport !== 'bluetooth' && printer.transport !== 'usb')
      throw new PrintError('no-compatible-interface', `${printer.transport} has no connection`)
    const permitted = (await withAbort(this.#options.listPermitted(), signal)).find((device) =>
      isSameDevice(printer, device),
    )
    if (permitted) return permitted
    if (silent) throw new PrintError('aborted', 'Needs the chooser')
    // The browser remembers USB devices with a serial number, so this one is not plugged in.
    if (printer.usbSerialNumber && this.#entries.has(printer.id))
      throw new PrintError('connect-failed', 'The USB device is not plugged in')
    const name = (printer.transport === 'bluetooth' && printer.deviceName) || undefined
    const chosen = await withAbort(this.#options.request(printer.transport, { name }), signal)
    const isExpected =
      isSameDevice(printer, chosen) ||
      // Every browser has its own Bluetooth ids.
      (chosen.kind === 'bluetooth' && (!name || chosen.name === name))
    if (!isExpected) throw new PrintError('different-device', `"${chosen.name}" is another device`)
    return chosen
  }

  /**
   * Connects to a device that is not saved yet and saves it. The server recognises a known printer by its
   * name or serial number; `separate` saves another one all the same.
   */
  async add(
    device: DiscoveredPrinter,
    model: { driver: PrinterDriver; config?: DriverConfig },
    { signal, separate }: { signal?: AbortSignal; separate?: boolean } = {},
  ): Promise<SavedPrinter> {
    const { driver, config = null } = model
    const connection = new PrinterConnection(device.createTransport(driver), driver)
    const openPage = this.#openPages.find(null, device)
    if (openPage) connection.restoreOpenPage(openPage)
    await this.#openLink(connection, signal)
    return this.#saveNew({ connection, device }, driver, {
      separate,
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
    const openPage = this.#openPages.find(null, null)
    if (openPage) connection.restoreOpenPage(openPage)
    await connection.connect()
    return this.#saveNew({ connection, device: null }, driver, { transport: 'virtual', name })
  }

  async #saveNew(
    link: Pick<Entry, 'connection' | 'device'>,
    driver: PrinterDriver,
    input: Partial<PrinterInput> & Pick<PrinterInput, 'transport'>,
  ): Promise<SavedPrinter> {
    const { suppliedLabel } = driver.capabilities
    const roll = suppliedLabel && rollFromSize(suppliedLabel, null)
    let printer: SavedPrinter
    try {
      printer = await this.#options.save({ driverId: driver.id, name: driver.name, roll, ...input })
    } catch (error) {
      await link.connection.disconnect()
      throw error
    }
    this.#openPages.claim(printer.id, link.device)
    this.#adopt(printer, link)
    applyTuning(link.connection, printer)
    this.#errors.delete(printer.id)
    this.select(printer.id)
    return printer
  }

  /**
   * Call after the model of a printer was changed. Connects again if it was connected. A label that is
   * being printed is not cut off; the next `connect` notices the change.
   */
  async applyModel(printer: SavedPrinter): Promise<void> {
    const entry = this.#entries.get(printer.id)
    if (!entry || entry.driverKey === getDriverKey(printer) || entry.connection.isPrinting) return
    const wasConnected = entry.connection.getSnapshot().state === 'connected'
    await entry.connection.disconnect()
    if (wasConnected) await this.connect(printer, { silent: true })
  }

  async disconnect(id: string): Promise<void> {
    await this.#entries.get(id)?.connection.disconnect()
  }

  /** Completes an interrupted label, which may feed a blank one. A failure is shown with the printer. */
  async finishLabel(id: string): Promise<void> {
    const connection = this.#entries.get(id)?.connection
    if (!connection || connection.isPrinting) return
    this.#errors.delete(id)
    try {
      await connection.finishOpenPage()
      await connection.refreshStatus()
    } catch (error) {
      this.#errors.set(id, toPrintError(error, 'write-failed'))
      this.#update()
    }
  }

  /**
   * Asks all connected printers how they are. Few tell by themselves, so without this an old "out of
   * labels" would stay. Leaves out those that are printing or in the middle of an interrupted label.
   */
  refreshStatus(): void {
    for (const { connection } of this.#entries.values()) {
      if (connection.getSnapshot().state !== 'connected') continue
      // A link that is gone is reported by the transport.
      connection.refreshStatus().catch(() => undefined)
    }
  }

  /** Call after the tuning of a printer was changed. */
  applyTuning(printer: SavedPrinter): void {
    const connection = this.#entries.get(printer.id)?.connection
    if (!connection) return
    applyTuning(connection, printer)
    this.#update()
  }

  /** Drops everything known about a printer that was removed, except for a label it is waiting for. */
  async forget(id: string): Promise<void> {
    const entry = this.#entries.get(id)
    // First, because that may interrupt a label.
    await entry?.connection.disconnect()
    this.#openPages.release(id)
    this.#entries.delete(id)
    this.#errors.delete(id)
    const wasSelected = this.#snapshot.selectedId === id
    if (wasSelected) this.#options.memory?.save(null)
    this.#update(wasSelected ? { selectedId: null } : {})
  }

  #adopt(printer: SavedPrinter, link: Pick<Entry, 'connection' | 'device'>): Entry {
    const entry: Entry = { ...link, driverKey: getDriverKey(printer) }
    this.#entries.set(printer.id, entry)
    let openPage: OpenPage | null = null
    const followOpenPage = () => {
      if (entry.connection.openPage === openPage) return
      openPage = entry.connection.openPage
      this.#openPages.set(printer.id, link.device, openPage)
    }
    followOpenPage()
    entry.connection.subscribe(() => {
      if (this.#entries.get(printer.id) !== entry) return
      followOpenPage()
      this.#update()
    })
    return entry
  }

  #update(change: { selectedId?: string | null } = {}): void {
    const ids = new Set([...this.#entries.keys(), ...this.#attempts.keys(), ...this.#errors.keys()])
    const links = new Map<string, PrinterLink>()
    for (const id of ids) {
      const connection = this.#entries.get(id)?.connection
      const { state, lost, status } = connection?.getSnapshot() ?? OFFLINE_LINK
      links.set(id, {
        // Also while the chooser is open or the browser is asked for permitted devices.
        state: this.#attempts.has(id) && state === 'disconnected' ? 'connecting' : state,
        lost,
        status,
        error: this.#errors.get(id) ?? null,
        unfinished: connection ? getUnfinished(connection) : null,
      })
    }
    this.#snapshot = { ...this.#snapshot, ...change, links }
    for (const listener of this.#listeners) listener()
  }
}
