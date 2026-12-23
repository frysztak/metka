import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { PauseReason, PrinterDriver, PrinterStatus, PrintError } from '@/lib/printing'
import { trpc } from '@/lib/trpc'
import {
  OFFLINE_LINK,
  type PrinterLink,
  type SavedPrinter,
  type UnfinishedLabel,
} from './connections'
import { withPrinterName } from './printer-names'
import { getLoadedRoll, type LoadedRoll } from './rolls'
import { connections, printTasks } from './session'

/** A saved printer, named in the language of the app, together with its connection. */
export interface PrinterView {
  printer: SavedPrinter
  /** `null` for system printers and for models this version does not know. */
  driver: PrinterDriver | null
  isSystem: boolean
  /** System printers are always `connected`: there is nothing to connect. */
  state: 'disconnected' | 'connecting' | 'connected'
  lost: boolean
  status: PrinterStatus
  error: PrintError | null
  loaded: LoadedRoll
  /** Why it cannot print although it is connected. */
  problem: PauseReason | null
  /** Has to be completed before the printer can be used; its status is unknown until then. */
  unfinished: UnfinishedLabel | null
}

/** What the running task waits for, as a string because the task itself changes all the time. */
function getPause(): string | null {
  const task = printTasks.getSnapshot()
  if (!task || task.result || !task.job?.pauseReason) return null
  return `${task.job.pauseReason} ${task.spec.printer.id}`
}

function getProblem(
  { id, ignoreStatus }: SavedPrinter,
  { state, status }: PrinterLink,
  driver: PrinterDriver | null,
  pause: string | null,
): PauseReason | null {
  if (state !== 'connected') return null
  const isCoverOpen = status.coverOpen && driver?.capabilities.reports.coverVerified
  if (pause === `cover-open ${id}` || (isCoverOpen && !ignoreStatus)) return 'cover-open'
  return pause === `out-of-labels ${id}` || (status.paperOut && !ignoreStatus)
    ? 'out-of-labels'
    : null
}

export function usePrintTask() {
  return useSyncExternalStore(printTasks.subscribe, printTasks.getSnapshot, printTasks.getSnapshot)
}

export function usePrinters() {
  const query = useQuery(trpc.printers.list.queryOptions())
  const { links, selectedId } = useSyncExternalStore(
    connections.subscribe,
    connections.getSnapshot,
    connections.getSnapshot,
  )
  const pause = useSyncExternalStore(printTasks.subscribe, getPause, getPause)
  const printers = (query.data ?? []).map((saved): PrinterView => {
    const printer = withPrinterName(saved)
    const link = links.get(printer.id) ?? OFFLINE_LINK
    const isSystem = printer.transport === 'system'
    const driver = connections.getDriver(printer)
    return {
      ...link,
      printer,
      driver,
      isSystem,
      state: isSystem ? 'connected' : link.state,
      loaded: getLoadedRoll(printer.roll, link.state === 'connected' ? link.status : {}),
      problem: getProblem(printer, link, driver, pause),
    }
  })
  const active =
    printers.find(({ printer }) => printer.id === selectedId) ??
    printers.find(({ printer }) => printer.isDefault) ??
    printers[0] ??
    null
  return { printers, active, isLoaded: query.isSuccess, error: query.error, retry: query.refetch }
}
