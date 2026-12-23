/** What went wrong when saving. When to try again is in `save-retry.ts`. */
import { TRPCClientError } from '@trpc/client'
import { DocumentProblemError, ForeignAnswerError } from '@/lib/labels'

/** Timeout and "slow down": the same request can work later. */
const TEMPORARY = [408, 429]

/** HTTP status of an answer that is not from the API. */
function getForeignStatus(error: unknown): number | null {
  const isForeign = error instanceof TRPCClientError && error.cause instanceof ForeignAnswerError
  return isForeign ? error.cause.status : null
}

const getData = (error: unknown): object | null =>
  error instanceof TRPCClientError && typeof error.data === 'object' ? error.data : null

export function isNotFound(error: unknown): boolean {
  const data = getData(error)
  return data !== null && 'code' in data && data.code === 'NOT_FOUND'
}

export type SaveFailure =
  /** No connection, or a proxy that cannot reach the server. Temporary. */
  | { kind: 'unreachable' }
  /** The server ran into an error of its own, e.g. a full disk. Temporary; not about the label. */
  | { kind: 'server-error' }
  | { kind: 'deleted' }
  | { kind: 'too-large' }
  | { kind: 'invalid'; elementId: string | null }
  /** Sending the same again would give the same answer. */
  | { kind: 'refused' }

export function getSaveFailure(error: unknown): SaveFailure {
  if (error instanceof DocumentProblemError) {
    const { code, elementId } = error.problem
    return code === 'too-large' ? { kind: 'too-large' } : { kind: 'invalid', elementId }
  }
  if (isNotFound(error)) return { kind: 'deleted' }
  const status = getForeignStatus(error)
  if (status === 413) return { kind: 'too-large' }
  const data = getData(error)
  if (data) {
    const code = 'httpStatus' in data ? Number(data.httpStatus) : 0
    return { kind: code >= 500 || TEMPORARY.includes(code) ? 'server-error' : 'refused' }
  }
  const isRefused = status !== null && status >= 400 && status < 500 && !TEMPORARY.includes(status)
  return { kind: isRefused ? 'refused' : 'unreachable' }
}
