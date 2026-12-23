/** Calls back after some time, of which only the parts between `start` and `pause` count. */
export class Countdown {
  readonly #onEnd: () => void
  #remainingMs: number
  #startedAt = 0
  #timer: ReturnType<typeof setTimeout> | null = null

  constructor(ms: number, onEnd: () => void) {
    this.#remainingMs = ms
    this.#onEnd = onEnd
  }

  start(): void {
    if (this.#timer !== null) return
    this.#startedAt = Date.now()
    this.#timer = setTimeout(() => {
      this.#timer = null
      this.#remainingMs = 0
      this.#onEnd()
    }, this.#remainingMs)
  }

  pause(): void {
    if (this.#timer === null) return
    clearTimeout(this.#timer)
    this.#timer = null
    this.#remainingMs = Math.max(0, this.#remainingMs - (Date.now() - this.#startedAt))
  }
}
