import { PrintError, toPrintError } from './errors'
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
import { delay, Listeners } from './util'

/** Pause between status queries (phomymo ble.js queryAll waits 100 ms). */
const QUERY_DELAY_MS = 60

export interface ConnectionSnapshot {
  state: TransportState
  /** The link was lost rather than closed. Reset by the next `connect()`. */
  lost: boolean
  /** Last known values; empty for printers that report nothing. */
  status: PrinterStatus
  /** The running or most recent job. */
  job: PrintJob | null
}

/** More than Bluetooth stacks keep of writes without response. */
const UNSENT_BYTES = 2048

/** A page whose image has been announced to the printer, but not been sent completely. */
export interface OpenPage {
  /**
   * Image bytes the printer still takes, whatever they are. A chunk that failed counts as missing, so
   * this may be too many, but should never be too few: zeros behind an image do nothing.
   */
  rasterLeft: number
  /** Size of the announced image. */
  rasterBytes: number
  /** What ends the page. */
  finish: readonly EncodedSegment[]
  printMs: number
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
   * @internal Left behind by a job that broke off; the next one completes it, also after connecting
   * again. UNVERIFIED on real printers, but the cheaper mistake: these printers have a battery and are
   * not reset by a lost link, so one may well wait for the rest of the image. Without the rest it takes
   * the next label for it and prints the remainder as garbage, on any number of labels. If it did drop
   * the image, the zeros come outside of any command. No ESC/POS command starts with NUL, so they
   * should be skipped (no source confirms it); the footer then feeds to the next gap, at worst one blank
   * label.
   */
  openPage: OpenPage | null = null
  readonly #events = new Listeners<PrinterEvent>()

  constructor(transport: Transport, driver: PrinterDriver) {
    this.transport = transport
    this.driver = driver
    this.#snapshot = { state: transport.state, lost: false, status: {}, job: null }
    let parser = driver.createStatusParser()
    transport.onStateChange(({ state, unexpected }) => {
      if (state === 'connecting') parser = driver.createStatusParser()
      if (unexpected && this.openPage) {
        // Chunks the browser had accepted, but not sent.
        const { rasterLeft, rasterBytes } = this.openPage
        this.openPage.rasterLeft = Math.min(rasterBytes, rasterLeft + UNSENT_BYTES)
      }
      this.#update(
        state === 'connecting' ? { state, lost: false, status: {} } : { state, lost: unexpected },
      )
    })
    transport.onData((data) => {
      for (const event of parser?.push(data) ?? []) {
        if (event.type === 'status') {
          const status = { ...this.#snapshot.status, ...event.status }
          if (this.#coverReportWrong) delete status.coverOpen
          this.#update({ status })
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
   * runs or after one broke off, because the printer would take the query for image data.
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

  #update(change: Partial<ConnectionSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change }
    this.#changes.emit()
  }
}
