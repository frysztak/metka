import {
  type Bitmap1,
  type JobSnapshot,
  type LabelSize,
  type PrinterConnection,
  PrintError,
  type PrintJob,
  type PrintSettings,
  toPrintError,
} from '@/lib/printing'
import type { SavedPrinter } from './connections'
import type { Roll } from './rolls'

/** Everything needed to print, also a second time or on another roll. */
export interface PrintSpec {
  printer: SavedPrinter
  /** `id` is `null` if it is not a stored label. */
  label: { id: string | null; name: string }
  copies: number
  settings: PrintSettings
  /** Compared with the roll a printer reports. Left out if the length does not matter. */
  size?: LabelSize
  ignoreMediaMismatch: boolean
  /** What the user said is loaded, for messages. */
  roll: Roll | null
  render: (copyIndex: number) => Promise<Bitmap1>
  /** Copies differ (serial numbers), so each one has to be rendered. */
  isSerial: boolean
  /** The built-in test label. */
  isTest?: boolean
  /** The same label, scaled to another roll. */
  fitTo: ((roll: Roll) => PrintSpec) | null
}

export interface TaskResult {
  outcome: 'completed' | 'cancelled' | 'failed'
  error: PrintError | null
}

export interface PrintTask {
  id: number
  spec: PrintSpec
  /** Copies that came out in all attempts so far. */
  completedCopies: number
  /** Copies printed before the current attempt. */
  earlierCopies: number
  isCancelling: boolean
  job: JobSnapshot | null
  batteryPercent: number | null
  /** `null` while it is running. */
  result: TaskResult | null
}

interface PrintTasksOptions {
  connect: (printer: SavedPrinter, signal: AbortSignal) => Promise<PrinterConnection>
  /** A stored label came out at least once. */
  onPrinted: (labelId: string) => void
}

/**
 * The print task the user is looking at; one at a time. Lives outside React, so that it survives
 * closing the dialog and changing pages. Fits `useSyncExternalStore`.
 */
export class PrintTasks {
  readonly #options: PrintTasksOptions
  readonly #listeners = new Set<() => void>()
  #task: PrintTask | null = null
  #job: PrintJob | null = null
  #connecting = new AbortController()
  #lastId = 0

  constructor(options: PrintTasksOptions) {
    this.#options = options
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): PrintTask | null => this.#task

  get isActive(): boolean {
    return this.#task !== null && this.#task.result === null
  }

  /** Never rejects; how it went is in the snapshot. Does nothing while another task is running. */
  async start(spec: PrintSpec): Promise<void> {
    if (this.isActive) return
    this.#task = {
      id: ++this.#lastId,
      spec,
      completedCopies: 0,
      earlierCopies: 0,
      isCancelling: false,
      job: null,
      batteryPercent: null,
      result: null,
    }
    this.#emit()
    await this.#run()
  }

  /** Prints what is missing after a failure. Call it from a click handler, it may open the chooser. */
  async retry(): Promise<void> {
    const failed = this.#task?.result
    if (!this.#task || !failed) return
    this.#update({ earlierCopies: this.#task.completedCopies, job: null, result: null })
    await this.#run()
    // Closing the chooser changes nothing: keep showing what went wrong before.
    if (this.#task?.result?.error?.code === 'chooser-cancelled') this.#update({ result: failed })
  }

  /** Stops after the current label, or at once while still connecting. */
  cancel(): void {
    if (!this.isActive) return
    this.#update({ isCancelling: true })
    this.#connecting.abort()
    this.#job?.cancel()
  }

  /** Goes on although the printer still reports a problem. */
  resume(): void {
    this.#job?.resume()
  }

  /** Like `resume`, and never pauses this task for such reports again. */
  ignoreStatus(): void {
    if (!this.#task) return
    const { spec } = this.#task
    this.#update({ spec: { ...spec, printer: { ...spec.printer, ignoreStatus: true } } })
    this.#job?.ignoreStatus()
  }

  /** With an `id` only if that is still the current task. */
  dismiss(id = this.#task?.id): void {
    if (!this.#task || this.isActive || this.#task.id !== id) return
    this.#task = null
    this.#emit()
  }

  async #run(): Promise<void> {
    if (!this.#task) return
    const { spec, earlierCopies } = this.#task
    let result: TaskResult
    try {
      result = await this.#print(spec, earlierCopies)
    } catch (error) {
      result = this.#task.isCancelling
        ? { outcome: 'cancelled', error: null }
        : { outcome: 'failed', error: toPrintError(error, 'invalid-job') }
    }
    this.#job = null
    this.#update({ result, isCancelling: false })
    if (spec.label.id !== null && this.#task.completedCopies > earlierCopies)
      this.#options.onPrinted(spec.label.id)
  }

  async #print(spec: PrintSpec, offset: number): Promise<TaskResult> {
    const cancelled = { outcome: 'cancelled', error: null } as const
    this.#connecting = new AbortController()
    const connection = await this.#options.connect(spec.printer, this.#connecting.signal)
    if (this.#task?.isCancelling) return cancelled
    const bitmap = await spec.render(offset)
    if (this.#task?.isCancelling) return cancelled
    const job = connection.print({
      bitmap,
      copies: spec.copies - offset,
      renderCopy: spec.isSerial ? (index) => spec.render(offset + index) : undefined,
      settings: spec.settings,
      label: spec.size,
      ignoreMediaMismatch: spec.ignoreMediaMismatch,
      ignoreStatus: spec.printer.ignoreStatus,
      copyDelayMs: spec.printer.copyDelayMs ?? undefined,
    })
    this.#job = job
    const showProgress = () => {
      const snapshot = job.getSnapshot()
      this.#update({
        job: snapshot,
        completedCopies: offset + snapshot.completedCopies,
        batteryPercent: connection.status.batteryPercent ?? null,
      })
    }
    const stop = job.subscribe(showProgress)
    showProgress()
    const { outcome, error } = await job.done
    stop()
    return { outcome, error }
  }

  #update(change: Partial<PrintTask>): void {
    if (!this.#task) return
    this.#task = { ...this.#task, ...change }
    this.#emit()
  }

  #emit(): void {
    for (const listener of this.#listeners) listener()
  }
}
