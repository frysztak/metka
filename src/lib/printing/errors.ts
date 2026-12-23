import type { LabelSize } from './types'

/** Every failure the UI has to distinguish. Texts belong to the UI (i18n); `message` is for logs. */
export type PrintErrorCode =
  | 'unsupported-browser'
  | 'insecure-context'
  | 'chooser-cancelled'
  /** Another printer was chosen than the one to connect again. */
  | 'different-device'
  | 'permission-denied'
  | 'connect-failed'
  | 'interface-busy'
  | 'no-compatible-interface'
  | 'disconnected'
  | 'write-failed'
  | 'aborted'
  | 'busy'
  | 'media-mismatch'
  | 'printer-cancelled'
  | 'invalid-job'

export interface PrintErrorDetails {
  /** `media-mismatch`: what the design needs and what the printer says is loaded. */
  label?: LabelSize
  loadedLabel?: LabelSize
}

export class PrintError extends Error {
  readonly code: PrintErrorCode
  readonly details: PrintErrorDetails

  constructor(
    code: PrintErrorCode,
    message: string,
    options: { cause?: unknown; details?: PrintErrorDetails } = {},
  ) {
    super(message, { cause: options.cause })
    this.name = 'PrintError'
    this.code = code
    this.details = options.details ?? {}
  }
}

export function isPrintError(error: unknown): error is PrintError {
  return error instanceof PrintError
}

export function errorName(error: unknown): string {
  return error instanceof Error || error instanceof DOMException ? error.name : ''
}

export function errorMessage(error: unknown): string {
  return error instanceof Error || error instanceof DOMException ? error.message : String(error)
}

/** Wraps an unknown error, keeping an existing PrintError as is. */
export function toPrintError(error: unknown, fallback: PrintErrorCode): PrintError {
  return isPrintError(error)
    ? error
    : new PrintError(fallback, errorMessage(error), { cause: error })
}
