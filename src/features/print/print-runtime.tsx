import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useSettings } from '@/lib/use-settings'
import { PrintAnnouncer } from './print-announcer'
import { BatteryNotice, DoneNotice, PrintTaskCard } from './print-notices'
import { connections, printTasks } from './session'
import type { PrintTask } from './tasks'
import { toastClassName, Unobtrusive } from './unobtrusive'
import { usePrinters, usePrintTask } from './use-printers'

const DONE_MS = 6000
const BATTERY_MS = 8000
const STATUS_INTERVAL_MS = 5000
/** For attempts no click has asked for; printers are often switched off. */
const SILENT_CONNECT_MS = 15_000

/**
 * Mounted once in the root route. Home of app-wide printing behaviour: reconnecting to the last
 * printer, and print progress, result and warning toasts that outlive the dialog.
 */
export function PrintRuntime() {
  useReconnect()
  useLiveStatus()
  useTaskToasts()
  return <PrintAnnouncer />
}

/** Connects to the printer used last when the app opens, if the browser allows it without a click. */
function useReconnect() {
  const { settings, isLoaded } = useSettings()
  const { active: view, isLoaded: arePrintersLoaded } = usePrinters()
  const isDone = useRef(false)
  useEffect(() => {
    if (isDone.current || !isLoaded || !arePrintersLoaded) return
    isDone.current = true
    if (!settings.reconnectToLastPrinter || !view || view.isSystem) return
    if (view.state !== 'disconnected') return
    connections
      .connect(view.printer, { silent: true, signal: AbortSignal.timeout(SILENT_CONNECT_MS) })
      .catch(() => undefined)
  }, [isLoaded, arePrintersLoaded, view, settings.reconnectToLastPrinter])
}

/** Keeps labels, cover and battery up to date while somebody is looking. */
function useLiveStatus() {
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) connections.refreshStatus()
    }
    const timer = setInterval(refresh, STATUS_INTERVAL_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
}

type Phase = 'open' | 'done' | 'cancelled' | null

function getPhase(task: PrintTask | null): Phase {
  if (!task) return null
  const outcome = task.result?.outcome
  return outcome === 'completed' ? 'done' : outcome === 'cancelled' ? 'cancelled' : 'open'
}

function useTaskToasts() {
  const task = usePrintTask()
  const id = task?.id
  const phase = getPhase(task)
  const isRunning = task?.result === null
  const hasLowBattery = task?.job?.warnings.includes('low-battery') ?? false
  // The cards differ in height.
  const card = `${task?.result?.outcome}-${task?.isCancelling}-${task?.job?.pauseReason}`
  const latest = useRef(task)
  useEffect(() => {
    latest.current = task
  })

  // Everything that needs attention stays; it follows the task by itself.
  useEffect(() => {
    if (phase !== 'open') return
    // Sonner only measures a toast again when it gets new content.
    toast.custom(
      () => (
        <Unobtrusive hasDock>
          <PrintTaskCard key={card} />
        </Unobtrusive>
      ),
      {
        className: toastClassName,
        id: `print-${id}`,
        duration: Infinity,
        dismissible: false,
      },
    )
  }, [id, phase, card])

  useEffect(() => {
    if (phase !== 'open') return
    return () => {
      toast.dismiss(`print-${id}`)
    }
  }, [id, phase])

  useEffect(() => {
    const finished = latest.current
    if (!finished || (phase !== 'done' && phase !== 'cancelled')) return
    const toastId = `print-${id}-result`
    toast.custom(
      () => (
        <Unobtrusive lifetimeMs={DONE_MS} onExpire={() => printTasks.dismiss(id)}>
          <DoneNotice task={finished} onClose={() => toast.dismiss(toastId)} />
        </Unobtrusive>
      ),
      {
        className: toastClassName,
        id: toastId,
        duration: Infinity,
        // Swiped away.
        onDismiss: () => printTasks.dismiss(id),
      },
    )
    // Makes room for the next task, and for the buttons of the print dialog.
    return () => {
      toast.dismiss(toastId)
    }
  }, [id, phase])

  useEffect(() => {
    const percent = latest.current?.batteryPercent
    if (!hasLowBattery || percent === null || percent === undefined) return
    const toastId = `print-${id}-battery`
    toast.custom(
      () => (
        <Unobtrusive lifetimeMs={BATTERY_MS} onExpire={() => toast.dismiss(toastId)}>
          <BatteryNotice percent={percent} />
        </Unobtrusive>
      ),
      {
        className: toastClassName,
        id: toastId,
        duration: Infinity,
      },
    )
  }, [id, hasLowBattery])

  useEffect(() => {
    if (!isRunning) return
    // Closing the page in the middle of an image leaves the printer waiting for the rest.
    const confirmLeaving = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', confirmLeaving)
    return () => window.removeEventListener('beforeunload', confirmLeaving)
  }, [isRunning])
}
