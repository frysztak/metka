import { PrintError, toPrintError } from './errors'
import { createBitmap } from './bitmap'
import { PrintJob, type PrintRequest } from './job'
import { MAX_COPIES } from './limits'
import type { Transport, TransportState } from './transport/transport'
import type {
  EncodedSegment,
  PrinterDriver,
  PrinterEvent,
  PrinterStatus,
  Unsubscribe,
} from './types'
import { startTimer } from './timer'
import { delay, Listeners, withAbort } from './util'

/** Pause between status queries (phomymo ble.js queryAll waits 100 ms). */
const QUERY_DELAY_MS = 60

const toHex = (data: Uint8Array) => Array.from(data, (byte) => byte.toString(16).padStart(2, '0'))

export interface ConnectionSnapshot {
  state: TransportState
  /** The link was lost rather than closed. Reset by the next `connect()`. */
  lost: boolean
  /** Last known values; empty for printers that report nothing. */
  status: PrinterStatus
  /** The running or most recent job. */
  job: PrintJob | null
  /** Set while the printer may be in the middle of an image. See `finishOpenPage`. */
  openPage: OpenPage | null
  /** Progress of `finishOpenPage`, from 0 to 1. */
  finishing: number | null
}

/** Length of `GS v 0 m xL xH yL yH`, the command that announces an image. */
const RASTER_HEADER_BYTES = 8

/**
 * A link that is dead is reported as lost after 32 s at the latest, the longest supervision timeout
 * Bluetooth allows. What was handed over longer ago than that has arrived.
 */
const ARRIVAL_MS = 32_000

/** How long to wait, on top of the estimate, until a completed label counts as printed. */
const COMPLETION_GRACE_MS = 3000

/**
 * A page the printer may not have received completely, so that it takes whatever comes next for the
 * rest of the image. Only what is needed to get it out of there; JSON, to outlive the browser tab.
 */
export interface OpenPage {
  /** Size of the largest raster block on its way. A printer never waits for more than that. */
  blockBytes: number
  printMs: number
}

export interface FinishOptions {
  signal?: AbortSignal
  /** Ends the waiting for the printer, but not the sending. */
  stopWaiting?: AbortSignal
  /** From 0 to 1. */
  onProgress?: (progress: number) => void
  graceMs?: number
}

function isSameStatus(a: PrinterStatus, b: PrinterStatus): boolean {
  const { loadedLabel: labelA, ...restA } = a
  const { loadedLabel: labelB, ...restB } = b
  const keys = new Set([...Object.keys(restA), ...Object.keys(restB)]) as Set<keyof typeof restA>
  return (
    labelA?.widthMm === labelB?.widthMm &&
    labelA?.heightMm === labelB?.heightMm &&
    [...keys].every((key) => restA[key] === restB[key])
  )
}

/** What ends a page, which is the same for every label. */
function getFinish(driver: PrinterDriver): EncodedSegment[] {
  const segments = driver.encode({ bitmap: createBitmap(8, 1), settings: {} })
  return [...segments].filter(({ kind }) => kind === 'finish')
}

function withLargerBlock(page: OpenPage, other: OpenPage | null): OpenPage {
  return { ...page, blockBytes: Math.max(page.blockBytes, other?.blockBytes ?? 0) }
}

/**
 * A printer the app is using: one transport, one driver and what the printer said about itself.
 * `subscribe` and `getSnapshot` fit React's `useSyncExternalStore`.
 */
export class PrinterConnection {
  readonly transport: Transport
  readonly driver: PrinterDriver
  #snapshot: ConnectionSnapshot
  readonly #changes = new Listeners<void>()
  #refresh: Promise<void> | null = null
  #coverReportWrong = false
  /**
   * Whether a page that was interrupted by the end of the connection is completed after connecting
   * again. Otherwise the app takes for granted that the printer has dropped it.
   */
  finishesInterrupted = true
  /** The open page is from an earlier connection. */
  #isInterrupted = false
  /** Handed over completely, but the printer has not said that it came out. */
  #unproven: { page: OpenPage; at: number } | null = null
  #mayBeSwallowed = false
  #finishing: Promise<void> | null = null
  readonly #events = new Listeners<PrinterEvent>()
  /** The last message of each type, as hex. */
  readonly #heard = new Map<string, string>()

  constructor(transport: Transport, driver: PrinterDriver) {
    this.transport = transport
    this.driver = driver
    this.#snapshot = {
      state: transport.state,
      lost: false,
      status: {},
      job: null,
      openPage: null,
      finishing: null,
    }
    let parser = driver.createStatusParser()
    transport.onStateChange(({ state, unexpected }) => {
      if (state === 'connecting') parser = driver.createStatusParser()
      if (state === 'disconnected') this.#onDisconnect(unexpected)
      if (state === 'connecting') this.#dropUnwanted()
      this.#update(
        state === 'connecting' ? { state, lost: false, status: {} } : { state, lost: unexpected },
      )
    })
    transport.onData((data) => {
      this.#logNews(data)
      for (const event of parser?.push(data) ?? []) {
        if (event.type === 'status') {
          const status = { ...this.#snapshot.status, ...event.status }
          if (this.#coverReportWrong) delete status.coverOpen
          // Most answers to regular questions bring nothing new.
          if (!isSameStatus(status, this.#snapshot.status)) this.#update({ status })
        }
        this.#events.emit(event)
      }
    })
  }

  readonly subscribe = (listener: () => void): Unsubscribe => this.#changes.add(listener)

  readonly getSnapshot = (): ConnectionSnapshot => this.#snapshot

  get status(): PrinterStatus {
    return this.#snapshot.status
  }

  /** What `finishOpenPage` has to send, or `null` if nothing was interrupted. */
  get openPage(): OpenPage | null {
    return this.#snapshot.openPage
  }

  /** Takes over what is known about the printer from another connection or an earlier visit. */
  restoreOpenPage(openPage: OpenPage): void {
    this.#isInterrupted = true
    this.#update({ openPage })
    if (this.transport.state !== 'disconnected') this.#dropUnwanted()
  }

  setFinishesInterrupted(value: boolean): void {
    this.finishesInterrupted = value
    if (this.transport.state !== 'disconnected') this.#dropUnwanted()
  }

  /** Rough time the sending part of `finishOpenPage` takes. */
  get finishEstimateMs(): number {
    const { openPage } = this.#snapshot
    if (!openPage) return 0
    return this.transport.estimateTransferMs(openPage.blockBytes + RASTER_HEADER_BYTES)
  }

  /** Connects, or reconnects after the link was lost, and asks for the printer's status. */
  async connect(options: { signal?: AbortSignal } = {}): Promise<void> {
    await this.transport.connect(options)
    // Not awaited: a printer that does not answer is still usable.
    void this.refreshStatus().catch(() => undefined)
  }

  disconnect(): Promise<void> {
    return this.transport.disconnect()
  }

  /**
   * Asks the printer for its status; answers arrive as snapshot changes. Does nothing while a job
   * runs or after one broke off, because the printer would take the query for image data. Then the
   * status stays unknown until `finishOpenPage`, which every job starts with.
   */
  async refreshStatus(): Promise<void> {
    if (this.isPrinting || this.openPage) return
    if (!this.#refresh) {
      this.#refresh = this.sendStatusQueries().finally(() => {
        this.#refresh = null
      })
    }
    await this.#refresh
  }

  /**
   * Gets the printer out of an interrupted image. It may be anywhere in it: a link that breaks takes
   * along any amount of data the browser had accepted. So instead of guessing what is missing, this
   * sends zeros for a whole raster block. They complete the block the printer is in, whichever that is;
   * the surplus arrives outside of any command, where printers should skip it, because no ESC/POS command
   * starts with NUL (UNVERIFIED, no source confirms it). Then it ends the page. The blocks that would have
   * followed are not sent. README, "After an interrupted label", tells what each printer does.
   *
   * May feed paper, so only call it when the user knows. Rejects, and closes the connection, if it fails.
   */
  finishOpenPage(options: FinishOptions = {}): Promise<void> {
    if (!this.openPage) return Promise.resolve()
    this.#finishing ??= this.#finish(options).finally(() => {
      this.#finishing = null
      this.#update({ finishing: null })
    })
    return withAbort(this.#finishing, options.signal)
  }

  async #finish(options: FinishOptions): Promise<void> {
    const { signal, stopWaiting, onProgress, graceMs = COMPLETION_GRACE_MS } = options
    const page = this.openPage
    if (!page) return
    const total = page.blockBytes + RASTER_HEADER_BYTES
    let sent = 0
    let isPrinted = false
    let wake: (() => void) | null = null
    const isSent = () => sent >= total
    const showProgress = () => {
      this.#update({ finishing: sent / total })
      onProgress?.(sent / total)
    }
    const stopEvents = this.onEvent(({ type }) => {
      if (type === 'print-complete') isPrinted = true
      wake?.()
    })
    const stopState = this.transport.onStateChange(() => wake?.())
    try {
      showProgress()
      while (!isSent()) {
        await this.transport.write(new Uint8Array(Math.min(total - sent, 1024)), {
          signal,
          onWritten: (byteCount) => {
            sent += byteCount
            showProgress()
          },
        })
      }
      isPrinted = false
      for (const { bytes, delayAfterMs } of getFinish(this.driver)) {
        await this.transport.write(bytes, { signal })
        if (delayAfterMs) await delay(delayAfterMs, signal)
      }
      const deadline = Date.now() + page.printMs + graceMs
      const isOver = () => isPrinted || Date.now() >= deadline || stopWaiting?.aborted
      while (!isOver()) {
        if (this.transport.state !== 'connected')
          throw new PrintError('disconnected', 'Connection to the printer lost')
        await new Promise<void>((resolve) => {
          const stopTimer = startTimer(deadline - Date.now(), done)
          function done() {
            stopTimer()
            stopWaiting?.removeEventListener('abort', done)
            resolve()
          }
          stopWaiting?.addEventListener('abort', done)
          wake = done
        })
      }
      this.pageDone(isPrinted)
    } catch (cause) {
      // Sending anything else would end up in the image. The next attempt needs a new connection.
      await this.disconnect().catch(() => undefined)
      throw new PrintError('disconnected', 'The previous label could not be completed', { cause })
    } finally {
      stopEvents()
      stopState()
    }
  }

  /** @internal Call before announcing an image, because even a failed write may have arrived. */
  pageStarted(page: OpenPage): void {
    this.#isInterrupted = false
    this.#update({ openPage: withLargerBlock(page, this.#getUnproven()) })
  }

  /**
   * @internal Call when a page was handed over and the time for printing it is over. Returns whether
   * it certainly came out: while an earlier page is unproven, the printer's report may be about that.
   */
  pageDone(isPrinted: boolean): boolean {
    const page = this.openPage
    const isProven = isPrinted && !this.#getUnproven()
    this.#unproven = isProven || !page ? null : { page, at: Date.now() }
    this.#update({ openPage: null })
    return isProven
  }

  /** @internal Whether the next label may end up in an old image, because that was not completed. */
  takeSwallowRisk(): boolean {
    const risk = this.#mayBeSwallowed
    this.#mayBeSwallowed = false
    return risk
  }

  #getUnproven(): OpenPage | null {
    const unproven = this.#unproven
    return unproven && Date.now() - unproven.at < ARRIVAL_MS ? unproven.page : null
  }

  /**
   * A page that was handed over completely may still have been lost with the link. Not if the user closes
   * it at rest: it was working then, and a label for nothing after every disconnect would be worse.
   */
  #onDisconnect(unexpected: boolean): void {
    const unproven = unexpected || this.isPrinting ? this.#getUnproven() : null
    this.#unproven = null
    this.#isInterrupted = true
    if (!this.openPage && unproven) this.#update({ openPage: unproven })
  }

  #dropUnwanted(): void {
    if (this.finishesInterrupted || !this.#isInterrupted || !this.openPage) return
    this.#mayBeSwallowed = true
    this.#update({ openPage: null })
  }

  /** @internal Settles when no query of `refreshStatus` is on its way any more. */
  get queriesDone(): Promise<void> {
    return this.#refresh?.catch(() => undefined) ?? Promise.resolve()
  }

  get isPrinting(): boolean {
    return this.#snapshot.job?.isActive ?? false
  }

  /** Starts printing. Throws a PrintError right away if the request makes no sense or a job is running. */
  print(request: PrintRequest): PrintJob {
    if (this.isPrinting) throw new PrintError('busy', 'Another job is still printing')
    const { copies = 1 } = request
    if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
      throw new PrintError('invalid-job', `Invalid number of copies: ${copies}`)
    }
    const job = new PrintJob(this, request)
    this.#update({ job })
    void job.run().finally(() => this.#update({}))
    return job
  }

  /** @internal For PrintJob, which knows when it is safe. */
  async sendStatusQueries(signal?: AbortSignal): Promise<void> {
    if (!this.transport.canReceive) return
    for (const query of this.driver.statusQueries) {
      try {
        await this.transport.write(query, { signal })
      } catch (error) {
        throw toPrintError(error, 'write-failed')
      }
      await delay(QUERY_DELAY_MS, signal)
    }
  }

  /** @internal */
  forgetBlockingStatus(): void {
    const { paperOut: _paperOut, coverOpen: _coverOpen, ...status } = this.#snapshot.status
    this.#update({ status })
  }

  /** @internal A label came out although the cover was reported open: the driver misreads it. */
  ignoreCoverReports(): void {
    this.#coverReportWrong = true
    const { coverOpen: _coverOpen, ...status } = this.#snapshot.status
    this.#update({ status })
  }

  /** @internal */
  onEvent(listener: (event: PrinterEvent) => void): Unsubscribe {
    return this.#events.add(listener)
  }

  /**
   * What the messages mean is unverified on most printers, so the console (level "Verbose") shows them
   * when they change. Not while printing, when some printers send flow control all the time.
   */
  #logNews(data: Uint8Array): void {
    // Outside of a page, that is in tests, nobody reads it.
    if (this.isPrinting || typeof document === 'undefined') return
    const hex = toHex(data)
    const type = hex.slice(0, 2).join(' ')
    const message = hex.join(' ')
    if (this.#heard.get(type) === message) return
    this.#heard.set(type, message)
    console.debug(`${this.driver.name} says: ${message}`)
  }

  #update(change: Partial<ConnectionSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change }
    this.#changes.emit()
  }
}
