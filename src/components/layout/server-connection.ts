import { useQuery } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { queryClient, trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'
import { getServerState } from './server-state'

const CHECK_INTERVAL = 30_000
const RETRY_INTERVAL = 5_000

/** Asks the server for its state now and then. All callers share one request. */
export function useServerHealth() {
  const health = useQuery(
    trpc.health.queryOptions(undefined, {
      refetchInterval: (query) =>
        query.state.status === 'success' ? CHECK_INTERVAL : RETRY_INTERVAL,
    }),
  )
  const [lastError, setLastError] = useState(health.error)
  if (health.error && health.error !== lastError) setLastError(health.error)
  return { health, state: getServerState(health, lastError) }
}

/** Whether nothing can be saved, because the server cannot be reached or cannot write. */
export function useIsOffline(): boolean {
  return useServerHealth().state !== 'ok'
}

/** Loads everything again as soon as the server is back. Mounted once, in the shell. */
export function useReloadWhenOnline() {
  const isOffline = useIsOffline()
  useEffect(() => {
    if (!isOffline) return
    return () => void queryClient.invalidateQueries()
  }, [isOffline])
}

/** For `onError` of mutations: tells the user why nothing changed. */
export function showMutationError(error: unknown) {
  // Without `data` there was no answer from the API at all.
  const code = error instanceof TRPCClientError ? error.data?.code : undefined
  if (code === undefined) {
    toast.error(m.shell_error_offline())
    void queryClient.invalidateQueries(trpc.health.queryFilter())
  } else if (code === 'NOT_FOUND') {
    toast.error(m.shell_error_gone())
    void queryClient.invalidateQueries()
  } else {
    toast.error(m.shell_error_failed())
    // Perhaps it cannot write. Asking at once explains that sooner than the next regular check.
    if (code === 'INTERNAL_SERVER_ERROR') {
      void queryClient.invalidateQueries(trpc.health.queryFilter())
    }
  }
}
