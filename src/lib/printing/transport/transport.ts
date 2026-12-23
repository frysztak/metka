import { PrintError } from '../errors'
import type { Pacing, Unsubscribe } from '../types'
import { delay, Listeners } from '../util'

export type TransportKind = 'bluetooth' | 'usb' | 'virtual'
export type TransportState = 'disconnected' | 'connecting' | 'connected'

export interface TransportStateChange {
  state: TransportState
  /** The link was lost, as opposed to closed by `disconnect()`. */
  unexpected: boolean
}

export interface WriteOptions {
  signal?: AbortSignal
  /** Called with the size of every piece the device has accepted. */
  onWritten?: (byteCount: number) => void
}

/** A byte pipe to one particular device. Can be connected again after a disconnect. */
export interface Transport {
  readonly kind: TransportKind
  /** Bluetooth: per-origin id from the browser. USB: vendor, product and serial number. */
  readonly deviceId: string
  readonly deviceName: string
  readonly state: TransportState
  /** Whether data from the printer can arrive. Known once connected. */
  readonly canReceive: boolean
  connect(options?: { signal?: AbortSignal }): Promise<void>
  disconnect(): Promise<void>
  /**
   * Resolves when everything is handed over to the device. Rejects with a PrintError:
   * `disconnected`, `aborted` or `write-failed`. Must not be called concurrently.
   */
  write(data: Uint8Array, options?: WriteOptions): Promise<void>
  /** Overrides the driver's pacing; `null` goes back to it. */
  setPacing(pacing: Pacing | null): void
  /** Rough time `write` takes for this many bytes. */
  estimateTransferMs(byteCount: number): number
  onData(listener: (data: Uint8Array) => void): Unsubscribe
  onStateChange(listener: (change: TransportStateChange) => void): Unsubscribe
}

/** State keeping and chunked, paced writing shared by all transports. */
export abstract class BaseTransport implements Transport {
  abstract readonly kind: TransportKind
  abstract readonly deviceId: string
  abstract readonly deviceName: string
  abstract readonly canReceive: boolean
  protected abstract readonly chunkSize: number
  protected abstract readonly chunkDelayMs: number
  /** Rough duration of one `writeChunk`, for estimates. */
  protected abstract readonly chunkWriteMs: number

  #state: TransportState = 'disconnected'
  #pacing: Pacing = {}
  readonly #data = new Listeners<Uint8Array>()
  readonly #changes = new Listeners<TransportStateChange>()
  /** Aborted when the link goes down, so pending waits end at once. */
  protected link = new AbortController()

  get state(): TransportState {
    return this.#state
  }

  protected abstract open(signal: AbortSignal): Promise<void>
  protected abstract close(): Promise<void>
  protected abstract writeChunk(chunk: Uint8Array<ArrayBuffer>): Promise<void>

  async connect({ signal }: { signal?: AbortSignal } = {}): Promise<void> {
    if (this.#state === 'connected') return
    if (this.#state === 'connecting') throw new PrintError('busy', 'Already connecting')
    const link = new AbortController()
    this.link = link
    this.setState('connecting')
    try {
      // disconnect() ends a pending attempt, too.
      const either = signal ? AbortSignal.any([signal, link.signal]) : link.signal
      await this.open(either)
      if (either.aborted) throw new PrintError('aborted', 'Aborted while connecting')
    } catch (error) {
      await this.close().catch(() => undefined)
      this.setState('disconnected')
      throw error
    }
    this.setState('connected')
  }

  async disconnect(): Promise<void> {
    if (this.#state === 'disconnected') return
    this.setState('disconnected')
    this.link.abort()
    await this.close().catch(() => undefined)
  }

  setPacing(pacing: Pacing | null): void {
    this.#pacing = pacing ?? {}
  }

  async write(data: Uint8Array, { signal, onWritten }: WriteOptions = {}): Promise<void> {
    const { chunkSize = this.chunkSize, chunkDelayMs = this.chunkDelayMs } = this.#pacing
    for (let i = 0; i < data.length; i += chunkSize) {
      this.assertConnected()
      if (signal?.aborted) throw new PrintError('aborted', 'Aborted', { cause: signal.reason })
      // slice() copies: Web Bluetooth and WebUSB send the view, but the caller may reuse its buffer.
      const chunk = new Uint8Array(data.slice(i, i + chunkSize))
      await this.#race(this.writeChunk(chunk), signal)
      onWritten?.(chunk.length)
      if (chunkDelayMs > 0) await this.#race(delay(chunkDelayMs), signal)
    }
  }

  estimateTransferMs(byteCount: number): number {
    const { chunkSize = this.chunkSize, chunkDelayMs = this.chunkDelayMs } = this.#pacing
    return Math.ceil(byteCount / chunkSize) * (chunkDelayMs + this.chunkWriteMs)
  }

  onData(listener: (data: Uint8Array) => void): Unsubscribe {
    return this.#data.add(listener)
  }

  onStateChange(listener: (change: TransportStateChange) => void): Unsubscribe {
    return this.#changes.add(listener)
  }

  protected emitData(data: Uint8Array): void {
    this.#data.emit(data)
  }

  /** To be called by subclasses when the device goes away by itself. */
  protected handleLinkLost(): void {
    if (this.#state !== 'connected') return
    this.setState('disconnected', true)
    this.link.abort()
    void this.close().catch(() => undefined)
  }

  protected setState(state: TransportState, unexpected = false): void {
    if (this.#state === state) return
    this.#state = state
    this.#changes.emit({ state, unexpected })
  }

  protected assertConnected(): void {
    if (this.#state !== 'connected')
      throw new PrintError('disconnected', 'The printer is not connected')
  }

  /** Waits for a device operation, but not beyond an abort or the end of the connection. */
  #race<T>(operation: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
    const link = this.link.signal
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new PrintError('aborted', 'Aborted', { cause: signal?.reason }))
      const onLinkDown = () =>
        reject(new PrintError('disconnected', 'Connection to the printer lost'))
      const cleanUp = () => {
        signal?.removeEventListener('abort', onAbort)
        link.removeEventListener('abort', onLinkDown)
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      link.addEventListener('abort', onLinkDown, { once: true })
      if (link.aborted) onLinkDown()
      operation.then(resolve, reject).finally(cleanUp)
    })
  }
}
