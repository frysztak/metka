/** What went wrong when saving, and when to try again. */
import { TRPCClientError } from '@trpc/client'
import { DocumentProblemError, ForeignAnswerError } from '@/lib/labels'

const RETRY_MS = 4000
const MAX_RETRY_MS = 60_000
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
  /** No connection, or a proxy that cannot reach the server: worth trying again. */
  | { kind: 'unreachable' }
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
  if (getData(error)) return { kind: 'refused' }
  const isRefused = status !== null && status >= 400 && status < 500 && !TEMPORARY.includes(status)
  return { kind: isRefused ? 'refused' : 'unreachable' }
}

/**
 * Pause before saving again after a number of failures in a row while the server seemed to work. The
 * first time only its next sign of life is waited for. Every attempt sends the whole label.
 */
export function getRetryDelay(failures: number): number {
  return failures <= 1 ? 0 : Math.min(RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS)
}
