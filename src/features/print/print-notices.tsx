import {
  BatteryLowIcon,
  BluetoothOffIcon,
  CheckIcon,
  DiscIcon,
  PrinterIcon,
  TriangleAlertIcon,
  UnplugIcon,
  XIcon,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { formatDimensions } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import type { PrintError, PrintWarning } from '@/lib/printing'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { CompactNotice, Notice } from './notice'
import { rollFromSize } from './rolls'
import { saveSettings } from './printer-actions'
import { printTasks } from './session'
import type { PrintTask } from './tasks'
import { getErrorText } from './texts'
import { touchTargets } from './touch'
import { TASK_DOCK_PROPS } from './unobtrusive'
import { usePrintTask } from './use-printers'

function Card(props: { isAlert?: boolean; isCompact?: boolean; children: ReactNode }) {
  return (
    <div
      role={props.isAlert ? 'alert' : 'status'}
      className={cn(
        touchTargets,
        'flex w-full flex-col rounded-xl font-sans border bg-popover text-popover-foreground shadow-[0_8px_24px_-12px_rgb(0_0_0/.2)]',
        props.isCompact ? 'px-4 py-3.5' : 'gap-3.5 p-5',
      )}
    >
      {props.children}
    </div>
  )
}

const small = 'px-3 text-[13px] max-md:h-10'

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
  if (!job || job.state === 'preparing') return m.print_preparing()
  return m.print_progress({ current: earlierCopies + job.currentCopy, total: spec.copies })
}

/** Label of the button that prints what is missing. */
export function getRetryText({ spec, completedCopies, result }: PrintTask): string {
  const code = result?.error?.code
  if (code !== 'disconnected' && code !== 'connect-failed') return m.action_retry()
  return completedCopies > 0
    ? m.print_reconnect_more({ count: spec.copies - completedCopies })
    : m.print_reconnect()
}

/**
 * The task as a part of a page, between its content. Sticks to the edge of the screen if that part is
 * out of sight. A small screen has no room for that; there the page scrolls to it.
 */
export function TaskDock() {
  const task = usePrintTask()
  const ref = useRef<HTMLDivElement>(null)
  const isShown = task !== null && (!task.result || task.result.outcome === 'failed')
  const state = isShown && `${task.id} ${task.result?.outcome} ${task.job?.pauseReason}`
  useEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    if (state && rect && (rect.top < 0 || rect.bottom > window.innerHeight))
      ref.current?.scrollIntoView({ block: 'center' })
  }, [state])
  if (!isShown) return null
  return (
    <div
      ref={ref}
      {...TASK_DOCK_PROPS}
      className="[@media(min-height:700px)]:sticky top-2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[5] max-w-xl md:top-18 md:bottom-4"
    >
      <PrintTaskCard />
    </div>
  )
}

/** The running or interrupted print task, whatever state it is in. */
export function PrintTaskCard() {
  const task = usePrintTask()
  if (!task) return null
  const { result, job, isCancelling } = task
  if (result?.outcome === 'failed') return <FailedCard task={task} error={result.error} />
  if (job?.pauseReason && !isCancelling) return <PausedCard task={task} />
  // Also for the moment between the end of the task and the toast that reports it.
  return <ProgressCard task={task} />
}

/** Position of the bar: what was sent, over all attempts. */
function getPercent({ spec, earlierCopies, job }: PrintTask): number {
  const sent = job && job.bytesTotal > 0 ? (job.bytesSent / job.bytesTotal) * job.copies : 0
  return Math.min(100, Math.round(((earlierCopies + sent) / spec.copies) * 100))
}

/** What to say instead of the remaining time; the most pressing first. */
function getWarningText(warnings: readonly PrintWarning[]): string | null {
  if (warnings.includes('out-of-labels')) return m.print_warning_paper()
  if (warnings.includes('cover-open')) return m.print_warning_cover()
  return warnings.includes('overheated') ? m.print_overheated() : null
}

function ProgressCard({ task }: { task: PrintTask }) {
  const { spec, job, isCancelling } = task
  const warning = getWarningText(job?.warnings ?? [])
  const isPreparing = !job || job.state === 'preparing'
  return (
    <Card>
      <Notice
        tone="neutral"
        icon={PrinterIcon}
        title={getTaskTitle(task)}
        body={`${spec.printer.name} · ${spec.label.name}`}
      >
        <Progress aria-label={m.print_progress_label()} value={getPercent(task)} />
        <div className="flex min-h-8.5 items-center justify-between gap-3">
          {/* Would be read out every second. */}
          <span aria-live="off" className="text-[13px] text-muted-foreground">
            {isCancelling ? (
              m.print_cancelling_hint()
            ) : warning ? (
              warning
            ) : isPreparing ? null : (
              <RemainingTime key={job.remainingMs} ms={job.remainingMs} />
            )}
          </span>
          {!isCancelling && (
            <Button variant="outline" className={small} onClick={() => printTasks.cancel()}>
              {m.print_cancel()}
            </Button>
          )}
        </div>
      </Notice>
    </Card>
  )
}

/** Counts down by itself; the estimate is only renewed when something is sent. */
function RemainingTime({ ms }: { ms: number }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Date.now() - start), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(1, Math.ceil((ms - elapsed) / 1000))
  return seconds > 90
    ? m.print_minutes_left({ count: Math.round(seconds / 60) })
    : m.print_seconds_left({ count: seconds })
}

function PausedCard({ task }: { task: PrintTask }) {
  const { settings } = useSettings()
  const { roll } = task.spec
  const [isForever, setIsForever] = useState(false)
  const proceed = () => {
    if (!isForever) return printTasks.resume()
    printTasks.ignoreStatus()
    void saveSettings(task.spec.printer, { ignoreStatus: true })
  }
  const isCoverOpen = task.job?.pauseReason === 'cover-open'
  return (
    <Card isAlert>
      <Notice
        tone={isCoverOpen ? 'warning' : 'danger'}
        icon={isCoverOpen ? TriangleAlertIcon : DiscIcon}
        title={isCoverOpen ? m.print_cover_title() : m.print_paper_title()}
        body={
          isCoverOpen
            ? m.print_cover_body()
            : roll
              ? m.print_paper_body_size({ size: getSizeName(roll, settings.units) })
              : m.print_paper_body()
        }
      >
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span className="size-2 animate-pulse rounded-full bg-border-strong motion-reduce:animate-none" />
          {m.print_waiting()}
        </div>
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.print_continue_hint()}
        </p>
        <Label className="gap-2 text-[13px] font-normal pointer-coarse:min-h-11">
          <Checkbox checked={isForever} onCheckedChange={setIsForever} />
          {m.print_ignore_status()}
        </Label>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" className={small} onClick={() => printTasks.cancel()}>
            {m.print_cancel_print()}
          </Button>
          <Button variant="outline" className={small} onClick={proceed}>
            {m.print_continue_anyway()}
          </Button>
        </div>
      </Notice>
    </Card>
  )
}

function FailedCard({ task, error }: { task: PrintTask; error: PrintError | null }) {
  const { settings } = useSettings()
  const { spec, completedCopies } = task
  const { printer } = spec
  const kind =
    printer.transport === 'usb' || printer.transport === 'bluetooth' ? printer.transport : null
  const printed = m.print_partly_printed({ count: completedCopies, total: spec.copies })
  const close = (
    <Button variant="outline" className={small} onClick={() => printTasks.dismiss()}>
      {m.print_close()}
    </Button>
  )

  const { fitTo } = spec
  const reported = error?.code === 'media-mismatch' ? error.details : null
  if (reported?.loadedLabel && reported.label && fitTo) {
    const roll = rollFromSize(reported.loadedLabel, printer.roll)
    const format = (size: { widthMm: number; heightMm: number }) =>
      formatDimensions(
        { shape: 'rect', width: size.widthMm, height: size.heightMm },
        settings.units,
        getLocale(),
      )
    return (
      <Card isAlert>
        <Notice
          tone="warning"
          icon={TriangleAlertIcon}
          title={m.print_mismatch_title()}
          body={m.print_mismatch_body({
            label: format(reported.label),
            roll: format(reported.loadedLabel),
          })}
        >
          <div className="flex flex-wrap justify-end gap-2">
            {close}
            <Button
              variant="outline"
              className={small}
              onClick={() => void printTasks.start({ ...spec, ignoreMediaMismatch: true })}
            >
              {m.print_anyway()}
            </Button>
            <Button className={small} onClick={() => void printTasks.start(fitTo(roll))}>
              {m.print_fit_to({ size: format(reported.loadedLabel) })}
            </Button>
          </div>
        </Notice>
      </Card>
    )
  }

  const isLost = error?.code === 'disconnected'
  const canConnect = isLost || error?.code === 'connect-failed'
  return (
    <Card isAlert>
      <Notice
        tone="danger"
        icon={
          !canConnect ? TriangleAlertIcon : kind === 'bluetooth' ? BluetoothOffIcon : UnplugIcon
        }
        title={isLost ? m.print_lost_title({ name: printer.name }) : m.print_failed_title()}
        body={
          isLost
            ? `${printed} ${m.print_lost_check()} ${kind === 'usb' ? m.print_lost_hint_usb() : m.print_lost_hint()}`
            : `${completedCopies > 0 ? `${printed} ` : ''}${error ? getErrorText(error, kind) : ''}`
        }
      >
        <div className="flex flex-wrap justify-end gap-2">
          {close}
          <Button className={small} onClick={() => void printTasks.retry()}>
            {getRetryText(task)}
          </Button>
        </div>
      </Notice>
    </Card>
  )
}

/** Result toast; closes by itself. */
export function DoneNotice({ task, onClose }: { task: PrintTask; onClose: () => void }) {
  const { spec, completedCopies, result } = task
  const isComplete = result?.outcome === 'completed'
  return (
    <Card isCompact>
      <CompactNotice
        tone={isComplete ? 'success' : 'neutral'}
        icon={isComplete ? CheckIcon : XIcon}
        title={isComplete ? m.print_done({ count: completedCopies }) : m.print_cancelled()}
        body={
          isComplete
            ? spec.isTest
              ? m.print_done_hint_test()
              : m.print_done_hint()
            : m.print_partly_printed({ count: completedCopies, total: spec.copies })
        }
      >
        <Button
          variant="outline"
          className={small}
          onClick={() => {
            onClose()
            void printTasks.start(spec)
          }}
        >
          {m.print_again()}
        </Button>
      </CompactNotice>
    </Card>
  )
}

export function BatteryNotice({ percent }: { percent: number }) {
  return (
    <Card isCompact>
      <CompactNotice
        tone="warning"
        icon={BatteryLowIcon}
        title={m.print_battery_low({ percent })}
        body={m.print_battery_hint()}
      />
    </Card>
  )
}
