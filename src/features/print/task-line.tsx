import { CheckIcon, PrinterIcon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { m } from '@/paraglide/messages'
import { getRetryText, getTaskTitle } from './print-notices'
import { printTasks } from './session'
import { usePrintTask } from './use-printers'

/** The print task in one line, for dialogs: its toast stays away while they are open. */
export function TaskLine() {
  const task = usePrintTask()
  if (!task) return null
  const { result, job, isCancelling } = task
  const isFailed = result?.outcome === 'failed'
  const isPaused = !result && !isCancelling && job?.pauseReason != null
  const Icon = isFailed || isPaused ? TriangleAlertIcon : result ? CheckIcon : PrinterIcon
  const small = 'px-3 text-[13px]'
  return (
    <div
      role={isFailed || isPaused ? 'alert' : 'status'}
      data-print-line
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3.5 py-2"
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 basis-40 text-[13px] leading-normal font-medium">
        {getTaskTitle(task)}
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
        {isFailed && (
          <>
            <Button
              size="sm"
              variant="outline"
              className={small}
              onClick={() => printTasks.dismiss()}
            >
              {m.print_dismiss()}
            </Button>
            {result.error?.code !== 'media-mismatch' && (
              <Button
                size="sm"
                variant="outline"
                className={small}
                onClick={() => void printTasks.retry()}
              >
                {getRetryText(task)}
              </Button>
            )}
          </>
        )}
      </span>
    </div>
  )
}
