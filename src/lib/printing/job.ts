import { type Bitmap1, prepareBitmap } from './bitmap'
import type { PrinterConnection } from './connection'
import { PrintError, toPrintError } from './errors'
import type { EncodedSegment, LabelSize, PrinterEvent, PrintSettings, Unsubscribe } from './types'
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
  timing?: Partial<JobTiming>
}

export interface JobTiming {
  /** How long to wait for answers to the status queries before the first copy. */
  statusTimeoutMs: number
  /** How often to ask again while the printer is out of labels or open. */
  pollIntervalMs: number
  /** Extra time, on top of the estimate, before a copy counts as printed without confirmation. */
  completionGraceMs: number
  /** How long a cancelled job may take to finish the label it is on. */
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
export type PrintWarning = 'low-battery' | 'overheated'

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
  #cancelTimer: ReturnType<typeof setTimeout> | undefined
  #ignored = new Set<PauseReason>()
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
    this.#cancelTimer = setTimeout(() => this.#hardStop.abort(), this.#timing.cancelTimeoutMs)
    this.#update({ state: 'cancelling', pauseReason: null })
    this.#wake()
  }

  /** Continues a paused job although the printer still reports a problem ("I fixed it"). */
  resume(): void {
    if (this.#snapshot.pauseReason) this.#ignored.add(this.#snapshot.pauseReason)
    this.#wake()
  }

  /** @internal */
  async run(): Promise<void> {
    const stopEvents = this.#connection.onEvent((event) => this.#onEvent(event))
    const stopState = this.#connection.transport.onStateChange(() => this.#wake())
    let error: PrintError | null = null
    try {
      await this.#prepare()
      while (this.#snapshot.completedCopies < this.#snapshot.copies && !this.#cancelRequested) {
        this.#update({ currentCopy: this.#snapshot.completedCopies + 1 })
        await this.#waitWhileBlocked(true)
        if (this.#cancelRequested) break
        await this.#renderCopy(this.#snapshot.completedCopies)
        if (await this.#printCopy()) {
          this.#printedBytes += this.#bytesPerCopy
          this.#update({ completedCopies: this.#snapshot.completedCopies + 1 })
        }
      }
    } catch (cause) {
      error = toPrintError(cause, 'write-failed')
    } finally {
      clearTimeout(this.#cancelTimer)
      stopEvents()
      stopState()
    }
    const { completedCopies, copies } = this.#snapshot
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
    const { transport } = this.#connection
    const signal = this.#hardStop.signal
    let rasterLeft = 0
    let rasterStarted = false
    let intact = true
    this.#copyEvent = null
    this.#copyWasBlocked = false
    this.#copyStartedAt = Date.now()
    let copyBytes = 0

    for (const segment of this.#segments) {
      // No status queries inside image data: they would end up on the label.
      await this.#waitWhileBlocked(rasterLeft === 0)
      let { bytes } = segment
      if (this.#cancelRequested) {
        if (!rasterStarted) return false
        if (segment.kind !== 'finish') intact = false
        if (rasterLeft > 0) bytes = new Uint8Array(bytes.length)
        else if (segment.kind !== 'finish') continue
      }
      // Only what arrives from here on can be about this copy.
      if (segment.kind === 'finish' && this.#copyEvent === 'print-complete') this.#copyEvent = null
      await transport.write(bytes, { signal })
      if (segment.kind === 'raster-header') {
        rasterStarted = true
        rasterLeft = segment.rasterBytes ?? 0
      } else if (segment.kind === 'raster') {
        rasterLeft -= bytes.length
      }
      copyBytes += bytes.length
      this.#update({ bytesSent: this.#printedBytes + copyBytes })
      const next = Date.now() + (segment.delayAfterMs ?? 0)
      while (Date.now() < next) {
        this.#assertConnected()
        await this.#sleep(next - Date.now())
      }
    }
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
      if (this.#copyEvent === 'print-complete') break
      if (this.#copyEvent === 'print-cancelled') {
        if (this.#cancelRequested) return false
        // Given up because of missing labels or the open cover: print it again afterwards.
        if (this.#copyWasBlocked || this.#blockedBy()) return false
        throw new PrintError('printer-cancelled', 'The printer cancelled the job')
      }
      if (!this.#cancelRequested && this.#blockedBy()) {
        await this.#waitWhileBlocked(true, true)
        deadline = Date.now() + timeout
        continue
      }
      if (Date.now() >= deadline) {
        this.#confirmed = false
        break
      }
      await this.#sleep(deadline - Date.now())
    }
    if (!this.#copyWasBlocked) this.#measuredCopyMs = Date.now() - this.#copyStartedAt
    return true
  }

  #blockedBy(): PauseReason | null {
    const { paperOut, coverOpen } = this.#connection.status
    if (!coverOpen) this.#ignored.delete('cover-open')
    if (!paperOut) this.#ignored.delete('out-of-labels')
    // Closing the cover comes last when loading a roll, so it is the more useful message.
    if (coverOpen && !this.#ignored.has('cover-open')) return 'cover-open'
    if (paperOut && !this.#ignored.has('out-of-labels')) return 'out-of-labels'
    return null
  }

  /** With `untilPrinted`, also ends when the printer reports the current copy as done. */
  async #waitWhileBlocked(mayPoll: boolean, untilPrinted = false): Promise<void> {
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
      if (mayPoll && Date.now() >= nextPoll) {
        await this.#connection.sendStatusQueries(this.#hardStop.signal)
        nextPoll = Date.now() + this.#timing.pollIntervalMs
        continue
      }
      await this.#sleep(mayPoll ? nextPoll - Date.now() : this.#timing.pollIntervalMs)
    }
    if (paused && !this.#cancelRequested) this.#update({ state: 'printing', pauseReason: null })
  }

  #onEvent(event: PrinterEvent): void {
    if (event.type === 'status') {
      const warnings: PrintWarning[] = []
      const { batteryPercent, overheated } = this.#connection.status
      if (batteryPercent !== undefined && batteryPercent <= LOW_BATTERY_PERCENT)
        warnings.push('low-battery')
      if (overheated) warnings.push('overheated')
      if (warnings.join() !== this.#snapshot.warnings.join()) this.#update({ warnings })
    } else {
      this.#copyEvent = event.type
    }
    this.#wake()
  }

  #assertConnected(): void {
    if (this.#connection.transport.state !== 'connected') {
      throw new PrintError('disconnected', 'Connection to the printer lost')
    }
    if (this.#hardStop.signal.aborted) throw new PrintError('aborted', 'Aborted')
  }

  /** Ends early when anything happens that the waiting code has to look at. */
  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, Math.max(0, ms))
      const { signal } = this.#hardStop
      function done() {
        clearTimeout(timer)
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
    this.#snapshot = { ...next, remainingMs: change.remainingMs ?? this.#remainingMs(next) }
    this.#changes.emit()
  }
}
