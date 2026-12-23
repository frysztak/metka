import { type Bitmap1, prepareBitmap } from './bitmap'
import type { PrinterConnection } from './connection'
import { PrintError, toPrintError } from './errors'
import type { EncodedSegment, LabelSize, PrinterEvent, PrintSettings, Unsubscribe } from './types'
import { startTimer } from './timer'
import { Listeners, withAbort } from './util'

export interface PrintRequest {
  /** The label as designed, upright, at the driver's dpi. Rotation and head alignment are applied here. */
  bitmap: Bitmap1
  copies?: number
  /**
   * For labels that differ from copy to copy, such as serial numbers. Called right before each copy
   * after the first, with 1 for the second one. Without it every copy is `bitmap`.
   */
  renderCopy?: (copyIndex: number) => Promise<Bitmap1>
  settings?: PrintSettings
  /** Size the label was designed for; compared with the loaded roll if the printer can report it. */
  label?: LabelSize
  /** "Print anyway" */
  ignoreMediaMismatch?: boolean
  /** For printers that report an open cover or missing labels although all is well. */
  ignoreStatus?: boolean
  /** Pause between a printed copy and the next one. Default: the driver's. */
  copyDelayMs?: number
  timing?: Partial<JobTiming>
}

export interface JobTiming {
  /** How long to wait for answers to the status queries before the first copy. */
  statusTimeoutMs: number
  /** How often to ask again while the printer is out of labels or open. */
  pollIntervalMs: number
  /** Extra time, on top of the estimate, before a copy counts as printed without confirmation. */
  completionGraceMs: number
  /** How long a cancelled job waits for the printer to take more data before it gives up. */
  cancelTimeoutMs: number
}

const DEFAULT_TIMING: JobTiming = {
  statusTimeoutMs: 600,
  pollIntervalMs: 2000,
  completionGraceMs: 3000,
  cancelTimeoutMs: 15_000,
}

export const LOW_BATTERY_PERCENT = 15
const LABEL_TOLERANCE_MM = 1

export type PauseReason = 'out-of-labels' | 'cover-open'
/** A problem that pauses the job is a warning until then, for example while an image is being sent. */
export type PrintWarning = 'low-battery' | 'overheated' | PauseReason

export type JobState =
  | 'preparing'
  | 'printing'
  | 'paused'
  | 'cancelling'
  | 'completed'
  | 'cancelled'
  | 'failed'

export interface JobSnapshot {
  state: JobState
  copies: number
  /** Copy in progress, starting at 1. */
  currentCopy: number
  completedCopies: number
  bytesSent: number
  bytesTotal: number
  /** Rough. Does not count down by itself; recomputed on every update. */
  remainingMs: number
  /** Only while `paused`. The job continues by itself once the printer reports the problem solved. */
  pauseReason: PauseReason | null
  warnings: readonly PrintWarning[]
  /** Only when `failed`. */
  error: PrintError | null
}

export interface PrintResult {
  outcome: 'completed' | 'cancelled' | 'failed'
  completedCopies: number
  /** Copies for "reconnect and print N more". */
  remainingCopies: number
  /** `false` if the printer never confirmed some copy, so its success is an assumption. */
  confirmed: boolean
  error: PrintError | null
}

/** Runs one print request. Created by `PrinterConnection.print`. */
export class PrintJob {
  /** Always fulfilled, also when the job fails or is cancelled. */
  readonly done: Promise<PrintResult>
  readonly #connection: PrinterConnection
  readonly #request: PrintRequest
  readonly #timing: JobTiming
  /** The current copy, encoded. */
  #segments: readonly EncodedSegment[] = []
  #bytesPerCopy = 0
  #printMs = 0
  #encodedCopy = 0
  /** Size of the copies that are completed. */
  #printedBytes = 0
  readonly #changes = new Listeners<void>()
  /** Aborts device operations of a cancelled job that hang. */
  readonly #hardStop = new AbortController()
  #snapshot: JobSnapshot
  #finish: (result: PrintResult) => void = () => undefined
  #wake: () => void = () => undefined
  #cancelRequested = false
  #stopCancelTimer: () => void = () => undefined
  #ignored = new Set<PauseReason>()
  #ignoreStatus: boolean
  /** Whether "cover open" may pause the job. */
  #trustCover: boolean
  #confirmed = true
  #copyEvent: 'print-complete' | 'print-cancelled' | null = null
  #copyWasBlocked = false
  #copyStartedAt = 0
  #measuredCopyMs: number | null = null

  /** @internal */
  constructor(connection: PrinterConnection, request: PrintRequest) {
    this.#connection = connection
    this.#request = request
    this.#timing = { ...DEFAULT_TIMING, ...request.timing }
    this.#ignoreStatus = request.ignoreStatus ?? false
    this.#trustCover = connection.driver.capabilities.reports.coverVerified
    this.#encode(request.bitmap)
    this.done = new Promise((resolve) => {
      this.#finish = resolve
    })
    const copies = request.copies ?? 1
    this.#snapshot = {
      state: 'preparing',
      copies,
      currentCopy: 1,
      completedCopies: 0,
      bytesSent: 0,
      bytesTotal: this.#bytesPerCopy * copies,
      remainingMs: 0,
      pauseReason: null,
      warnings: [],
      error: null,
    }
    this.#snapshot = { ...this.#snapshot, remainingMs: this.#remainingMs(this.#snapshot) }
  }

  #encode(source: Bitmap1): void {
    const { driver } = this.#connection
    const settings = this.#request.settings ?? {}
    const bitmap = prepareBitmap(source, driver.capabilities, settings)
    // Raster segments are views of the bitmap, so holding on to all of them is cheap.
    this.#segments = [...driver.encode({ bitmap, settings })]
    this.#bytesPerCopy = this.#segments.reduce((sum, segment) => sum + segment.bytes.length, 0)
    this.#printMs = driver.estimatePrintMs(bitmap, settings)
  }

  readonly subscribe = (listener: () => void): Unsubscribe => this.#changes.add(listener)

  readonly getSnapshot = (): JobSnapshot => this.#snapshot

  get isActive(): boolean {
    return !['completed', 'cancelled', 'failed'].includes(this.#snapshot.state)
  }

  /**
   * Stops after the current label. If its image is only partly sent, the rest is sent blank: a
   * printer left waiting for image data would swallow the beginning of the next job.
   */
  cancel(): void {
    if (!this.isActive || this.#cancelRequested) return
    this.#cancelRequested = true
    this.#restartCancelTimer()
    this.#update({ state: 'cancelling', pauseReason: null })
    this.#wake()
  }

  /** Runs from the last sign of life, because the rest of a long label takes a while via Bluetooth. */
  #restartCancelTimer(): void {
    this.#stopCancelTimer()
    this.#stopCancelTimer = startTimer(this.#timing.cancelTimeoutMs, () => this.#hardStop.abort())
  }

  /** Continues a paused job although the printer still reports a problem ("I fixed it"). */
  resume(): void {
    if (this.#snapshot.pauseReason) this.#ignored.add(this.#snapshot.pauseReason)
    this.#wake()
  }

  /** Continues, and does not look at reports of missing labels or an open cover any more. */
  ignoreStatus(): void {
    this.#ignoreStatus = true
    this.#update({})
    this.#wake()
  }

  /** @internal */
  async run(): Promise<void> {
    const stopEvents = this.#connection.onEvent((event) => this.#onEvent(event))
    const stopState = this.#connection.transport.onStateChange(() => this.#wake())
    const { copies } = this.#snapshot
    const copyDelayMs = this.#request.copyDelayMs ?? this.#connection.driver.copyDelayMs ?? 0
    let error: PrintError | null = null
    try {
      await this.#finishOpenPage()
      await this.#prepare()
      while (this.#snapshot.completedCopies < this.#snapshot.copies && !this.#cancelRequested) {
        this.#update({ currentCopy: this.#snapshot.completedCopies + 1 })
        await this.#waitWhileBlocked()
        if (this.#cancelRequested) break
        await this.#renderCopy(this.#snapshot.completedCopies)
        if (await this.#printCopy()) {
          this.#printedBytes += this.#bytesPerCopy
          this.#update({ completedCopies: this.#snapshot.completedCopies + 1 })
          if (this.#snapshot.completedCopies < copies)
            await this.#pause(copyDelayMs, () => this.#cancelRequested)
        }
      }
    } catch (cause) {
      error = toPrintError(cause, 'write-failed')
    } finally {
      this.#stopCancelTimer()
      stopEvents()
      stopState()
    }
    const { completedCopies } = this.#snapshot
    // A connection lost after "cancel" does not matter to the user any more.
    const outcome =
      completedCopies === copies ? 'completed' : this.#cancelRequested ? 'cancelled' : 'failed'
    if (outcome !== 'failed') error = null
    this.#update({ state: outcome, error, pauseReason: null, remainingMs: 0 })
    this.#finish({
      outcome,
      completedCopies,
      remainingCopies: copies - completedCopies,
      confirmed: this.#confirmed,
      error,
    })
  }

  /** Writes data that ends up in the image announced last. */
  async #writeRaster(bytes: Uint8Array): Promise<void> {
    const { transport, openPage } = this.#connection
    await transport.write(bytes, {
      signal: this.#hardStop.signal,
      onWritten: (byteCount) => {
        if (openPage) openPage.rasterLeft -= byteCount
        if (this.#cancelRequested) this.#restartCancelTimer()
      },
    })
  }

  /**
   * After a job that broke off inside an image, the printer takes whatever comes next for the rest of
   * it. So the rest is sent blank before anything else.
   */
  async #finishOpenPage(): Promise<void> {
    const connection = this.#connection
    const page = connection.openPage
    if (!page) return
    try {
      while (page.rasterLeft > 0)
        await this.#writeRaster(new Uint8Array(Math.min(page.rasterLeft, 1024)))
      this.#copyEvent = null
      for (const { bytes, delayAfterMs } of page.finish) {
        await connection.transport.write(bytes, { signal: this.#hardStop.signal })
        await this.#pause(delayAfterMs ?? 0)
      }
      connection.openPage = null
    } catch (cause) {
      // Sending anything else would end up in the image. The next job tries again on a new connection.
      await connection.disconnect().catch(() => undefined)
      throw new PrintError('disconnected', 'The previous label could not be completed', { cause })
    }
    const deadline = Date.now() + page.printMs + this.#timing.completionGraceMs
    while (!this.#copyEvent && !this.#cancelRequested && Date.now() < deadline) {
      this.#assertConnected()
      await this.#sleep(deadline - Date.now())
    }
  }

  async #prepare(): Promise<void> {
    const connection = this.#connection
    const { reports } = connection.driver.capabilities
    await withAbort(connection.queriesDone, this.#hardStop.signal)
    this.#assertConnected()
    if (connection.transport.canReceive && connection.driver.statusQueries.length > 0) {
      // An old "out of labels" must not block a printer that has been refilled since.
      connection.forgetBlockingStatus()
      const deadline = Date.now() + this.#timing.statusTimeoutMs
      await connection.sendStatusQueries(this.#hardStop.signal)
      const answered = () =>
        (!reports.paper || connection.status.paperOut !== undefined) &&
        (!reports.cover || connection.status.coverOpen !== undefined)
      while (!answered() && !this.#cancelRequested && Date.now() < deadline) {
        this.#assertConnected()
        await this.#sleep(deadline - Date.now())
      }
    }
    const { label, ignoreMediaMismatch } = this.#request
    const { loadedLabel } = connection.status
    if (label && loadedLabel && !ignoreMediaMismatch && !this.#cancelRequested) {
      const differs = (a: number, b: number) => Math.abs(a - b) > LABEL_TOLERANCE_MM
      if (
        differs(label.widthMm, loadedLabel.widthMm) ||
        differs(label.heightMm, loadedLabel.heightMm)
      ) {
        throw new PrintError('media-mismatch', 'The loaded labels have a different size', {
          details: { label, loadedLabel },
        })
      }
    }
    if (!this.#cancelRequested) this.#update({ state: 'printing' })
  }

  async #renderCopy(copyIndex: number): Promise<void> {
    const { renderCopy } = this.#request
    if (!renderCopy || copyIndex === this.#encodedCopy) return
    try {
      this.#encode(await withAbort(renderCopy(copyIndex), this.#hardStop.signal))
    } catch (error) {
      throw toPrintError(error, 'invalid-job')
    }
    this.#encodedCopy = copyIndex
    const copiesLeft = this.#snapshot.copies - copyIndex
    this.#update({ bytesTotal: this.#printedBytes + copiesLeft * this.#bytesPerCopy })
  }

  /** Returns whether the copy came out; `false` means that it has to be printed again. */
  async #printCopy(): Promise<boolean> {
    const connection = this.#connection
    const { transport } = connection
    const signal = this.#hardStop.signal
    let intact = true
    this.#copyEvent = null
    this.#copyWasBlocked = false
    this.#copyStartedAt = Date.now()
    let copyBytes = 0

    // Does not pause before the page is complete: the printer cannot be asked for its status in the
    // middle of an image, so the job would not notice that the problem is solved.
    for (const segment of this.#segments) {
      let { bytes } = segment
      if (this.#cancelRequested) {
        if (!connection.openPage) return false
        if (segment.kind !== 'finish') intact = false
        if (connection.openPage.rasterLeft > 0) bytes = new Uint8Array(bytes.length)
        else if (segment.kind !== 'finish') continue
      }
      // Only what arrives from here on can be about this copy.
      if (segment.kind === 'finish' && this.#copyEvent === 'print-complete') this.#copyEvent = null
      if (segment.kind === 'raster-header') {
        // Before writing, because a header that fails may have arrived all the same.
        connection.openPage = {
          rasterLeft: segment.rasterBytes ?? 0,
          rasterBytes: segment.rasterBytes ?? 0,
          finish: this.#segments.filter(({ kind }) => kind === 'finish'),
          printMs: this.#printMs,
        }
      }
      if (segment.kind === 'raster') await this.#writeRaster(bytes)
      else await transport.write(bytes, { signal })
      copyBytes += bytes.length
      this.#update({ bytesSent: this.#printedBytes + copyBytes })
      await this.#pause(segment.delayAfterMs ?? 0)
    }
    connection.openPage = null
    // A cancelled label that came out partly blank does not count.
    return (await this.#waitForCompletion()) && intact
  }

  async #waitForCompletion(): Promise<boolean> {
    const { transport, driver } = this.#connection
    const canConfirm = driver.capabilities.reports.completion && transport.canReceive
    // Starting the next copy too early garbles it, so be generous when only a timeout tells the end.
    const timeout = canConfirm ? 2 * this.#printMs + this.#timing.completionGraceMs : this.#printMs
    let deadline = Date.now() + timeout
    for (;;) {
      this.#assertConnected()
      if (this.#copyEvent === 'print-complete') {
        const { reports } = driver.capabilities
        if (this.#connection.status.coverOpen && !reports.coverVerified && !this.#copyWasBlocked)
          this.#connection.ignoreCoverReports()
        break
      }
      const isOverdue = Date.now() >= deadline
      if (canConfirm && (isOverdue || this.#copyEvent === 'print-cancelled'))
        this.#trustCover = true
      if (this.#copyEvent === 'print-cancelled') {
        if (this.#cancelRequested) return false
        // Given up because of missing labels or the open cover: print it again afterwards.
        if (this.#copyWasBlocked || this.#blockedBy()) return false
        throw new PrintError('printer-cancelled', 'The printer cancelled the job')
      }
      if (!this.#cancelRequested && this.#blockedBy()) {
        await this.#waitWhileBlocked(true)
        deadline = Date.now() + timeout
        continue
      }
      if (isOverdue) {
        this.#confirmed = false
        break
      }
      await this.#sleep(deadline - Date.now())
    }
    if (!this.#copyWasBlocked) this.#measuredCopyMs = Date.now() - this.#copyStartedAt
    return true
  }

  #blockedBy(): PauseReason | null {
    if (this.#ignoreStatus) return null
    const { paperOut, coverOpen } = this.#connection.status
    if (!coverOpen) this.#ignored.delete('cover-open')
    if (!paperOut) this.#ignored.delete('out-of-labels')
    // Closing the cover comes last when loading a roll, so it is the more useful message.
    if (coverOpen && this.#trustCover && !this.#ignored.has('cover-open')) return 'cover-open'
    if (paperOut && !this.#ignored.has('out-of-labels')) return 'out-of-labels'
    return null
  }

  /** With `untilPrinted`, also ends when the printer reports the current copy as done. */
  async #waitWhileBlocked(untilPrinted = false): Promise<void> {
    let nextPoll = Date.now() + this.#timing.pollIntervalMs
    let paused = false
    for (;;) {
      this.#assertConnected()
      const reason = this.#blockedBy()
      if (!reason || this.#cancelRequested || (untilPrinted && this.#copyEvent)) break
      paused = true
      this.#copyWasBlocked = true
      if (this.#snapshot.pauseReason !== reason)
        this.#update({ state: 'paused', pauseReason: reason })
      if (Date.now() >= nextPoll) {
        await this.#connection.sendStatusQueries(this.#hardStop.signal)
        nextPoll = Date.now() + this.#timing.pollIntervalMs
        continue
      }
      await this.#sleep(nextPoll - Date.now())
    }
    if (paused && !this.#cancelRequested) this.#update({ state: 'printing', pauseReason: null })
  }

  #onEvent(event: PrinterEvent): void {
    if (event.type === 'status') this.#update({})
    else this.#copyEvent = event.type
    this.#wake()
  }

  #warnings(pauseReason: PauseReason | null): readonly PrintWarning[] {
    const { batteryPercent, overheated, coverOpen, paperOut } = this.#connection.status
    const isLow = batteryPercent !== undefined && batteryPercent <= LOW_BATTERY_PERCENT
    const isNews = (reason: PauseReason) =>
      !this.#ignoreStatus && !this.#ignored.has(reason) && reason !== pauseReason
    const warnings: PrintWarning[] = []
    if (isLow) warnings.push('low-battery')
    if (overheated) warnings.push('overheated')
    if (coverOpen && isNews('cover-open')) warnings.push('cover-open')
    if (paperOut && isNews('out-of-labels')) warnings.push('out-of-labels')
    const { warnings: current } = this.#snapshot
    return warnings.join() === current.join() ? current : warnings
  }

  #assertConnected(): void {
    if (this.#connection.transport.state !== 'connected') {
      throw new PrintError('disconnected', 'Connection to the printer lost')
    }
    if (this.#hardStop.signal.aborted) throw new PrintError('aborted', 'Aborted')
  }

  async #pause(ms: number, isOver = () => false): Promise<void> {
    const end = Date.now() + ms
    while (Date.now() < end && !isOver()) {
      this.#assertConnected()
      await this.#sleep(end - Date.now())
    }
  }

  /** Ends early when anything happens that the waiting code has to look at. */
  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const stop = startTimer(Math.max(0, ms), done)
      const { signal } = this.#hardStop
      function done() {
        stop()
        signal.removeEventListener('abort', done)
        resolve()
      }
      signal.addEventListener('abort', done)
      this.#wake = done
    })
  }

  #remainingMs({ copies, completedCopies, bytesSent }: JobSnapshot): number {
    const { transport } = this.#connection
    const transferMs = transport.estimateTransferMs(this.#bytesPerCopy)
    const delays = this.#segments.reduce((sum, segment) => sum + (segment.delayAfterMs ?? 0), 0)
    const perCopy = this.#measuredCopyMs ?? transferMs + delays + this.#printMs
    const progress = (bytesSent - this.#printedBytes) / this.#bytesPerCopy
    // While a copy is being sent, its physical printing is still ahead.
    const spent = Math.min(transferMs * progress, perCopy)
    return Math.max(0, Math.round((copies - completedCopies) * perCopy - spent))
  }

  #update(change: Partial<JobSnapshot>): void {
    const next = { ...this.#snapshot, ...change }
    if (this.#cancelRequested && next.state === 'printing') next.state = 'cancelling'
    next.warnings = this.#warnings(next.pauseReason)
    this.#snapshot = { ...next, remainingMs: change.remainingMs ?? this.#remainingMs(next) }
    this.#changes.emit()
  }
}
