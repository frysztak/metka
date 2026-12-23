/** What happens after saving has failed: when it is repeated, and what the user is told. */
import type { ServerState } from '@/components/layout/server-state'
import type { AutosaveState } from '@/lib/autosave'
import { getSaveFailure, type SaveFailure } from './save-errors'

const RETRY_MS = 4000
const MAX_RETRY_MS = 60_000

/** Saving is repeated without the user. After any other failure the same would happen again. */
export const isTemporary = (failure: SaveFailure | null): boolean =>
  failure?.kind === 'unreachable' || failure?.kind === 'server-error'

/** Sending the same again would fail again, but a changed document may be fine. */
export const isAboutDocument = (error: unknown): boolean => !isTemporary(getSaveFailure(error))

/**
 * Pause before saving again after a number of failures in a row while the server seemed to work. The
 * first time only its next sign of life is waited for. Every attempt sends the whole label.
 */
export function getRetryDelay(failures: number): number {
  return failures <= 1 ? 0 : Math.min(RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS)
}

/** Decides when to repeat after temporary failures. Times are in milliseconds, like `Date.now()`. */
export class SaveRetry {
  #failures = 0
  #failedAt: number | null = null
  #retryAt = 0
  #seen: AutosaveState<unknown> | null = null

  /** Call whenever something of this has changed. Returns what to do now. */
  follow(current: {
    state: AutosaveState<unknown>
    server: ServerState
    workedAt: number
    now: number
  }): 'check' | 'save' | null {
    const { state, server, workedAt, now } = current
    const isNew = state !== this.#seen
    this.#seen = state
    const hasFailed = state.status === 'error' && isTemporary(getSaveFailure(state.error))
    if (isNew && state.status === 'saved') this.saved()
    if (isNew && hasFailed) this.failed(now)
    if (server !== 'ok') this.serverFailed()
    if (isNew && hasFailed) return 'check'
    return hasFailed && server === 'ok' && this.isDue(workedAt) ? 'save' : null
  }

  failed(now: number): void {
    this.#failures++
    this.#failedAt = now
    this.#retryAt = now + getRetryDelay(this.#failures)
  }

  saved(): void {
    this.#failures = 0
    this.#failedAt = null
  }

  /** The server is away or cannot write. Once it is back, saving is worth a try at once. */
  serverFailed(): void {
    this.#failures = 0
    this.#retryAt = 0
  }

  /** `workedAt`: when the server last said that it works. Before the failure it does not count. */
  isDue(workedAt: number): boolean {
    return this.#failedAt !== null && workedAt > this.#failedAt && workedAt >= this.#retryAt
  }
}

export type SaveProblem = SaveFailure['kind'] | 'unwritable'

/** What the banner is about. Each text promises exactly what `SaveRetry` does. */
export function getSaveProblem(
  status: AutosaveState<unknown>['status'],
  failure: SaveFailure | null,
  server: ServerState,
): SaveProblem | null {
  // The dialog asks what to do; until then nothing is saved.
  if (status === 'conflict') return null
  // The server coming back does not help with these.
  if (failure && !isTemporary(failure)) return failure.kind
  if (server !== 'ok') return server
  return failure?.kind ?? null
}
