import { useQuery } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { queryClient, trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'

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
  // A query without data goes back to "pending" on every attempt; it is still offline then.
  const isOffline = health.isError || (health.isPending && health.errorUpdateCount > 0)
  return { health, isOffline }
}

/** Whether the server cannot be reached. Nothing can be saved then. */
export function useIsOffline(): boolean {
  return useServerHealth().isOffline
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
  }
}
