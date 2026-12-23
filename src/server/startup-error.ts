/** Metka cannot start, and the message says what to do. Shown without a stack trace. */
export class StartupError extends Error {
  override name = 'StartupError'
}
