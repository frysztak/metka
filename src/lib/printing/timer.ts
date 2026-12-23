/*
 * Timers for talking to a printer. Browsers slow the timers of a hidden page down to one per second,
 * later to one per minute, but not those of a worker. At 20 ms per chunk a label would otherwise
 * take minutes as soon as the user looks at another tab, with the printer stuck in the middle of it.
 */

/** Runs in the worker. Built from a string so that there is no file that could be missing offline. */
const WORKER_SOURCE =
  'onmessage = ({ data: [id, ms] }) => { setTimeout(() => postMessage(id), ms) }'

interface Pending {
  callback: () => void
  dueAt: number
}

class WorkerTimer {
  readonly #worker: Worker
  readonly #pending = new Map<number, Pending>()
  #lastId = 0

  constructor(worker: Worker, onBroken: () => void) {
    this.#worker = worker
    worker.addEventListener('message', ({ data }: MessageEvent<number>) => this.#fire(data))
    worker.addEventListener('error', () => {
      onBroken()
      for (const [id, { dueAt }] of this.#pending)
        setTimeout(() => this.#fire(id), dueAt - Date.now())
    })
  }

  start(ms: number, callback: () => void): () => void {
    const id = ++this.#lastId
    this.#pending.set(id, { callback, dueAt: Date.now() + ms })
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
    this.#worker.postMessage([id, ms])
    return () => {
      this.#pending.delete(id)
    }
  }

  #fire(id: number): void {
    const entry = this.#pending.get(id)
    this.#pending.delete(id)
    entry?.callback()
  }
}

/** `null`: not possible here. `undefined`: not tried yet. */
let shared: WorkerTimer | null | undefined

function createWorkerTimer(): WorkerTimer | null {
  // Tests and the server have no page that could be hidden.
  if (typeof document === 'undefined' || typeof Worker === 'undefined') return null
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }))
    return new WorkerTimer(new Worker(url), () => {
      shared = null
    })
  } catch {
    // For example forbidden by a content security policy.
    return null
  }
}

/** Like `setTimeout`, but on time in a hidden page, too. Returns a function that cancels it. */
export function startTimer(ms: number, callback: () => void): () => void {
  shared ??= shared === null ? null : createWorkerTimer()
  if (shared) return shared.start(Math.max(0, ms), callback)
  const timer = setTimeout(callback, ms)
  return () => clearTimeout(timer)
}
