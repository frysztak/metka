import { TRPCClientError } from '@trpc/client'

/** `unwritable`: the server answers, but cannot store anything, e.g. because its disk is full. */
export type ServerState = 'ok' | 'unreachable' | 'unwritable'

interface HealthQuery {
  isError: boolean
  isPending: boolean
  errorUpdateCount: number
}

/** `lastError`: from the latest check that failed; the query forgets it while it tries again. */
export function getServerState(health: HealthQuery, lastError: unknown): ServerState {
  // A query without data goes back to "pending" on every attempt; the problem is still there then.
  const hasFailed = health.isError || (health.isPending && health.errorUpdateCount > 0)
  if (!hasFailed) return 'ok'
  // A proxy in front of the server may answer with 503 as well, but not with an error of the API.
  const code = lastError instanceof TRPCClientError ? lastError.data?.code : undefined
  return code === 'SERVICE_UNAVAILABLE' ? 'unwritable' : 'unreachable'
}
