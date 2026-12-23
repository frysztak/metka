/** Longer than the pause within a double click or between the repeats of a key held down. */
const QUIET_TIME = 500

/**
 * For actions that must not happen twice by accident. The returned function runs a task, unless one is
 * still running or the last call was a moment ago: a second click may come after a fast answer, but
 * before the dialog or page has gone. `isPending` cannot do this, it changes only with the next render.
 * The task has to report its own errors. In components: `const [runOnce] = useState(createRunOnce)`.
 */
export function createRunOnce(now: () => number = () => performance.now()) {
  let isRunning = false
  let lastCall = Number.NEGATIVE_INFINITY
  return async (task: () => Promise<unknown>): Promise<void> => {
    const isRepeated = isRunning || now() - lastCall < QUIET_TIME
    lastCall = now()
    if (isRepeated) return
    isRunning = true
    try {
      await task()
    } catch {
      // Reported by the task.
    } finally {
      isRunning = false
    }
  }
}
