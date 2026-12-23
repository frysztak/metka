/** The one printing session of this browser tab, wired to the server and the browser. */
import type { inferRouterInputs } from '@trpc/server'
import {
  createDefaultRegistry,
  listPermittedPrinters,
  requestBluetoothPrinter,
  requestUsbPrinter,
  VirtualTransport,
} from '@/lib/printing'
import { queryClient, trpc, trpcClient } from '@/lib/trpc'
import type { AppRouter } from '@/server/trpc/router'
import { PrinterConnections, type SavedPrinter } from './connections'
import { PrintTasks } from './tasks'

export const driverRegistry = createDefaultRegistry()

const refreshPrinters = () => queryClient.invalidateQueries(trpc.printers.pathFilter())

/** Puts a changed row into the cached list at once, so nothing flickers until it is loaded again. */
function cachePrinter(printer: SavedPrinter): void {
  queryClient.setQueryData(trpc.printers.list.queryKey(), (list) =>
    list?.some((other) => other.id === printer.id)
      ? list.map((other) => (other.id === printer.id ? printer : other))
      : [...(list ?? []), printer],
  )
}

/** Without storage, for example in a strict private window, the value lasts until the page is closed. */
function createMemory(key: string) {
  let fallback: string | null = null
  return {
    load: () => {
      try {
        return localStorage.getItem(key)
      } catch {
        return fallback
      }
    },
    save: (value: string | null) => {
      fallback = value
      try {
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, value)
      } catch {
        // see above
      }
    },
  }
}

export const connections = new PrinterConnections({
  memory: createMemory('metka-last-printer'),
  openPageStorage: createMemory('metka-open-pages'),
  registry: driverRegistry,
  save: async (input) => {
    const printer = await trpcClient.printers.upsert.mutate(input)
    cachePrinter(printer)
    void refreshPrinters()
    return printer
  },
  listPermitted: () => listPermittedPrinters(driverRegistry),
  request: (kind, options) =>
    kind === 'bluetooth'
      ? requestBluetoothPrinter(driverRegistry, options)
      : requestUsbPrinter(driverRegistry),
  // Slow enough to see the progress.
  virtualTransport: new VirtualTransport({ latencyMs: 20, printMs: 600 }),
})

export const printTasks = new PrintTasks({
  connect: (printer, signal) => {
    // The user may have changed the tuning since the first attempt.
    const saved = queryClient
      .getQueryData(trpc.printers.list.queryKey())
      ?.find(({ id }) => id === printer.id)
    const { driverId, driverConfig } = printer
    return connections.connect({ ...printer, ...saved, driverId, driverConfig }, { signal })
  },
  onPrinted: (id) => {
    void trpcClient.labels.markPrinted
      .mutate({ id })
      .then(() => queryClient.invalidateQueries(trpc.labels.list.pathFilter()))
      // Deleted meanwhile, or the server is unreachable; not worth a message after printing worked.
      .catch(() => undefined)
  },
})

type SettingsInput = Omit<inferRouterInputs<AppRouter>['printers']['updateSettings'], 'id'>

/** Applies at once and is undone if the server refuses; then it rejects. */
export async function updatePrinter(
  printer: SavedPrinter,
  changes: SettingsInput & { name?: string },
): Promise<SavedPrinter> {
  const { name, ...settings } = changes
  const { modelName: _, ...columns } = changes
  await queryClient.cancelQueries(trpc.printers.list.pathFilter())
  const defined = Object.fromEntries(
    Object.entries(columns).filter(([, value]) => value !== undefined),
  )
  cachePrinter({ ...printer, ...defined, ...(name !== undefined && { nameIsAuto: false }) })
  try {
    let saved = printer
    if (Object.keys(settings).length > 0)
      saved = await trpcClient.printers.updateSettings.mutate({ id: printer.id, ...settings })
    if (name !== undefined)
      saved = await trpcClient.printers.rename.mutate({ id: printer.id, name })
    return saved
  } catch (error) {
    cachePrinter(printer)
    throw error
  } finally {
    void refreshPrinters()
  }
}

export async function setDefaultPrinter(id: string): Promise<void> {
  await trpcClient.printers.setDefault.mutate({ id })
  connections.select(id)
  await refreshPrinters()
}

export async function removePrinter(id: string): Promise<void> {
  await trpcClient.printers.delete.mutate({ id })
  await connections.forget(id)
  await refreshPrinters()
}

export async function addSystemPrinter(name: string): Promise<SavedPrinter> {
  const printer = await trpcClient.printers.upsert.mutate({
    driverId: null,
    transport: 'system',
    name,
  })
  cachePrinter(printer)
  void refreshPrinters()
  connections.select(printer.id)
  return printer
}
