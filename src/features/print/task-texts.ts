/** Translated texts about the print task. Call these during render, never at module level. */
import type { PrintWarning } from '@/lib/printing'
import { m } from '@/paraglide/messages'
import type { UnfinishedLabel } from './connections'
import type { PrintTask } from './tasks'

/** What the task is doing or what became of it, in a few words. */
export function getTaskTitle(task: PrintTask): string {
  const { spec, earlierCopies, completedCopies, result, job, isCancelling } = task
  if (result?.outcome === 'completed') return m.print_done({ count: completedCopies })
  if (result?.outcome === 'cancelled') return m.print_cancelled()
  if (result?.error?.code === 'disconnected') return m.print_lost_title({ name: spec.printer.name })
  if (result?.error?.code === 'media-mismatch') return m.print_mismatch_title()
  if (result) return m.print_failed_title()
  if (isCancelling) return m.print_cancelling()
  if (job?.pauseReason)
    return job.pauseReason === 'cover-open' ? m.print_cover_title() : m.print_paper_title()
  if (job && job.finishing !== null) return m.print_finishing_title()
  if (!job || job.state === 'preparing') return m.print_preparing()
  return m.print_progress({ current: earlierCopies + job.currentCopy, total: spec.copies })
}

/** Whether a task failed because of the connection. */
export function isConnectionProblem({ result }: PrintTask): boolean {
  const code = result?.error?.code
  return code === 'disconnected' || code === 'connect-failed'
}

/** Label of the button that prints what is missing. The printer may be connected again by now. */
export function getRetryText(task: PrintTask, isConnected: boolean): string {
  const { spec, completedCopies } = task
  const count = spec.copies - completedCopies
  if (!isConnectionProblem(task)) return m.action_retry()
  if (isConnected) return completedCopies > 0 ? m.print_more({ count }) : m.print_submit({ count })
  return completedCopies > 0 ? m.print_reconnect_more({ count }) : m.print_reconnect()
}

/** The most pressing first. */
const WARNING_ORDER: readonly PrintWarning[] = [
  'out-of-labels',
  'cover-open',
  'overheated',
  'low-battery',
]

function getWarningText(warning: PrintWarning, batteryPercent: number | null): string | null {
  if (warning === 'out-of-labels') return m.print_warning_paper()
  if (warning === 'cover-open') return m.print_warning_cover()
  if (warning === 'overheated') return m.print_overheated()
  return batteryPercent === null ? null : `${m.print_battery_low({ percent: batteryPercent })}.`
}

/** Everything the printer has complained about during the task. */
export function getWarningTexts({ job, batteryPercent }: PrintTask): string[] {
  return WARNING_ORDER.filter((warning) => job?.warnings.includes(warning)).flatMap(
    (warning) => getWarningText(warning, batteryPercent) ?? [],
  )
}

/** Below this, waiting needs no explanation. */
const NOTICEABLE_MS = 2000

/** What happens before the next label, because an earlier one was interrupted. */
export function getUnfinishedText({ estimateMs }: UnfinishedLabel): string {
  return estimateMs > NOTICEABLE_MS
    ? m.print_unfinished_hint_time({ count: Math.ceil(estimateMs / 1000) })
    : m.print_unfinished_hint()
}

/** `key` changes whenever there is something new to say. */
export function getAnnouncement(task: PrintTask | null): {
  key: string
  text: string
  isUrgent: boolean
} {
  if (!task) return { key: '', text: '', isUrgent: false }
  const { id, result, job, isCancelling, earlierCopies } = task
  const isPaused = !result && !isCancelling && job?.pauseReason != null
  const phase =
    result?.outcome ??
    (isCancelling
      ? 'cancelling'
      : (job?.pauseReason ??
        (!job || job.state === 'preparing'
          ? job && job.finishing !== null
            ? 'finishing'
            : 'preparing'
          : 'printing')))
  return {
    key: `${id} ${earlierCopies} ${phase} ${result?.error?.code}`,
    text: getTaskTitle(task),
    isUrgent: isPaused || result?.outcome === 'failed',
  }
}
