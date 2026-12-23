import { PrintError } from './errors'
import { startTimer } from './timer'
import type { Bytes, Unsubscribe } from './types'

export class Listeners<T> {
  readonly #set = new Set<(value: T) => void>()

  add(listener: (value: T) => void): Unsubscribe {
    // A wrapper, so registering the same function twice gives two independent subscriptions.
    const entry = (value: T) => listener(value)
    this.#set.add(entry)
    return () => {
      this.#set.delete(entry)
    }
  }

  emit(value: T): void {
    // A copy, so that listeners may subscribe again while being called.
    const current = Array.from(this.#set)
    for (const listener of current) listener(value)
  }
}

export function abortError(signal?: AbortSignal): PrintError {
  return new PrintError('aborted', 'Aborted', { cause: signal?.reason })
}

/** On time in a hidden page, too. */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal))
    const onAbort = () => {
      stop()
      reject(abortError(signal))
    }
    const stop = startTimer(ms, () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    })
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Rejects as soon as the signal aborts, even if the promise itself cannot be cancelled. */
export function withAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError(signal))
    if (signal.aborted) onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

export function concatBytes(parts: Iterable<Uint8Array>): Bytes {
  const list = [...parts]
  const out = new Uint8Array(list.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of list) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Expands a 16-bit Bluetooth UUID to its canonical string. */
export function bleUuid(short: number): string {
  return `0000${short.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`
}
