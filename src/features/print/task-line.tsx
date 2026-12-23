import { CheckIcon, PrinterIcon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { m } from '@/paraglide/messages'
import { printTasks } from './session'
import { getRetryText, getTaskTitle, getWarningTexts } from './task-texts'
import { useCountdown } from './use-countdown'
import { usePrinters, usePrintTask } from './use-printers'

/** How long a dialog that stays open shows what became of a task that needs no attention. */
const FINISHED_MS = 60_000

/** The print task in one line, for dialogs: its toast stays away while they are open. */
export function TaskLine() {
  const task = usePrintTask()
  const { printers } = usePrinters()
  const isDone = task?.result != null && task.result.outcome !== 'failed'
  useCountdown(isDone ? FINISHED_MS : null, false, () => printTasks.dismiss(task?.id))
  if (!task) return null
  const { result, job, isCancelling } = task
  const isConnected =
    printers.find(({ printer }) => printer.id === task.spec.printer.id)?.state === 'connected'
  const isFailed = result?.outcome === 'failed'
  const isPaused = !result && !isCancelling && job?.pauseReason != null
  const Icon = isFailed || isPaused ? TriangleAlertIcon : result ? CheckIcon : PrinterIcon
  const small = 'px-3 text-[13px]'
  return (
    <div
      data-print-line
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3.5 py-2"
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 basis-40 text-[13px] leading-normal font-medium">
        {getTaskTitle(task)}
        {getWarningTexts(task).map((text) => (
          <span key={text} className="block font-normal text-amber-700 dark:text-amber-400">
            {text}
          </span>
        ))}
      </span>
      <span className="ml-auto flex flex-wrap justify-end gap-2">
        {!result && !isCancelling && (
          <Button size="sm" variant="outline" className={small} onClick={() => printTasks.cancel()}>
            {m.print_cancel_print()}
          </Button>
        )}
        {isPaused && (
          <Button size="sm" className={small} onClick={() => printTasks.resume()}>
            {m.print_continue_anyway()}
          </Button>
        )}
        {result && (
          <Button
            size="sm"
            variant="outline"
            className={small}
            onClick={() => printTasks.dismiss()}
          >
            {m.print_dismiss()}
          </Button>
        )}
        {isFailed && result.error?.code !== 'media-mismatch' && (
          <Button
            size="sm"
            variant="outline"
            className={small}
            onClick={() => void printTasks.retry()}
          >
            {getRetryText(task, isConnected)}
          </Button>
        )}
      </span>
    </div>
  )
}
