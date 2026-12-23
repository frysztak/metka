import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { PrinterDriver, PrinterStatus, PrintError } from '@/lib/printing'
import { trpc } from '@/lib/trpc'
import { OFFLINE_LINK, type SavedPrinter } from './connections'
import { getLoadedRoll, type LoadedRoll } from './rolls'
import { connections, printTasks } from './session'

/** A saved printer together with its connection. */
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
  const printers = (query.data ?? []).map((printer): PrinterView => {
    const link = links.get(printer.id) ?? OFFLINE_LINK
    const isSystem = printer.transport === 'system'
    return {
      ...link,
      printer,
      driver: connections.getDriver(printer),
      isSystem,
      state: isSystem ? 'connected' : link.state,
      loaded: getLoadedRoll(printer.roll, link.state === 'connected' ? link.status : {}),
    }
  })
  const active =
    printers.find(({ printer }) => printer.id === selectedId) ??
    printers.find(({ printer }) => printer.isDefault) ??
    printers[0] ??
    null
  return { printers, active, isLoaded: query.isSuccess, error: query.error, retry: query.refetch }
}
