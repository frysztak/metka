/**
 * Finds the state of a label to open when the server may be slow or away. Framework-free; the
 * editor uses it through `labels.ts`.
 */

/** Resolves or rejects like `run`, but at the latest after `ms` with an error. Also ends `run`. */
export async function withTimeout<T>(
  ms: number,
  run: (signal: AbortSignal) => Promise<T>,
  outer?: AbortSignal,
): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort(new Error('Aborted'))
  const timer = setTimeout(() => controller.abort(new TimeoutError(ms)), ms)
  if (outer?.aborted) abort()
  outer?.addEventListener('abort', abort)
  try {
    // Not every request ends when it is told to.
    return await Promise.race([
      run(controller.signal),
      new Promise<never>((_resolve, reject) => {
        const fail = () => reject(controller.signal.reason)
        if (controller.signal.aborted) fail()
        else controller.signal.addEventListener('abort', fail)
      }),
    ])
  } finally {
    clearTimeout(timer)
    // Whatever has not finished is of no use any more.
    controller.abort()
    outer?.removeEventListener('abort', abort)
  }
}

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No answer after ${ms} ms`)
  }
}

export const OPEN_LIMITS = {
  /** The server says nothing at all, not even to a tiny request: it is away. */
  silentMs: 10_000,
  /** It is there, but the label takes long. Then rather a copy that may be old, if there is one. */
  withCopyMs: 20_000,
  /** The largest label (8 MB) at a little more than 1 Mbit/s. */
  withoutCopyMs: 60_000,
}

export interface OpenSource<Label> {
  /** The newest state on this device. */
  findCopy: () => Promise<Label | null>
  /** Must not be answered from a cache. */
  ask: (signal: AbortSignal) => Promise<Label>
  /** A tiny request, to tell a slow server from none. Any answer will do, also an error. */
  ping: (signal: AbortSignal) => Promise<unknown>
  /** The server knows that the label does not exist. */
  isGone: (error: unknown) => boolean
}

export interface LoadedLabel<Label> {
  label: Label
  /** `false`: a copy from this device, and the server could not be asked whether it is current. */
  isConfirmed: boolean
}

/**
 * What the server has, whenever it answers in time: also if a copy has a higher revision, as the
 * database may have been restored from a backup. Otherwise the copy; without one it throws.
 */
export async function openLabel<Label>(
  source: OpenSource<Label>,
  limits = OPEN_LIMITS,
): Promise<LoadedLabel<Label>> {
  const copy = await source.findCopy()
  const longest = copy === null ? limits.withoutCopyMs : limits.withCopyMs
  try {
    const label = await withTimeout(longest, async (signal) => {
      const answer = source.ask(signal)
      const silence = withTimeout(limits.silentMs, source.ping, signal).then(
        // Even a failed check is no proof; the label itself will tell.
        () => new Promise<never>(() => undefined),
        (error: unknown) => {
          if (error instanceof TimeoutError) throw error
          return new Promise<never>(() => undefined)
        },
      )
      return Promise.race([answer, silence])
    })
    return { label, isConfirmed: true }
  } catch (error) {
    if (source.isGone(error) || copy === null) throw error
    return { label: copy, isConfirmed: false }
  }
}

/** What to do with an opened copy, now that the server has told its current revision. */
export function resolveCopy(state: {
  openedRevision: number
  /** Grows when the editor has saved. */
  savedRevision: number
  serverRevision: number
  hasChanges: boolean
}): 'confirmed' | 'replace' | 'conflict' {
  const { openedRevision, savedRevision, serverRevision, hasChanges } = state
  // The server has accepted changes to the copy, so it was the newest version.
  if (savedRevision !== openedRevision) return 'confirmed'
  if (serverRevision === openedRevision) return 'confirmed'
  // With changes, saving will ask which version to keep.
  return hasChanges ? 'conflict' : 'replace'
}
