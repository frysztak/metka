import { type DecodedPage, PrintStreamDecoder } from '../decoder'
import { PHOMEMO_QUERY } from '../drivers/phomemo-status'
import type { Bytes, LabelSize, Unsubscribe } from '../types'
import { concatBytes, delay, Listeners } from '../util'
import { BaseTransport } from './transport'

export interface VirtualPrinterOptions {
  name?: string
  /** Pause per 1024 bytes, imitating a slow link. Default 0. */
  latencyMs?: number
  /** Time until a page is reported as printed. Default 0. */
  printMs?: number
  batteryPercent?: number
  paperOut?: boolean
  coverOpen?: boolean
  /** Reported only to the `virtual` driver. */
  loadedLabel?: LabelSize
  /** Drop the connection as soon as the page after this many arrives. */
  disconnectAfterPages?: number
  /** Drop a half-received image when the connection ends. */
  forgetsOnDisconnect?: boolean
  /** Run out of labels once this many pages are printed. */
  paperOutAfterPages?: number
  /** `false` imitates a printer that never reports anything. */
  responsive?: boolean
}

/**
 * An in-memory printer that speaks the Phomemo status protocol and accepts the output of every
 * built-in driver. Everything can be changed while connected, e.g. from a developer panel.
 */
export class VirtualTransport extends BaseTransport {
  readonly kind = 'virtual'
  readonly deviceId = 'virtual'
  readonly deviceName: string
  protected readonly chunkSize = 1024
  protected readonly chunkWriteMs = 0
  readonly options: VirtualPrinterOptions
  /** What would have been printed, oldest first. */
  readonly pages: DecodedPage[] = []
  readonly #received: Bytes[] = []
  readonly #pageListeners = new Listeners<DecodedPage>()
  #decoder = new PrintStreamDecoder()
  #unconfirmed = 0

  constructor(options: VirtualPrinterOptions = {}) {
    super()
    this.options = { batteryPercent: 82, ...options }
    this.deviceName = options.name ?? 'Virtual printer'
  }

  protected get chunkDelayMs(): number {
    return this.options.latencyMs ?? 0
  }

  get canReceive(): boolean {
    return this.options.responsive !== false
  }

  /** Every byte written so far. */
  get received(): Bytes {
    return concatBytes(this.#received)
  }

  onPage(listener: (page: DecodedPage) => void): Unsubscribe {
    return this.#pageListeners.add(listener)
  }

  clear(): void {
    this.pages.length = 0
    this.#received.length = 0
  }

  /** Changes the simulated state and reports it like a real printer would. */
  simulate(change: Omit<VirtualPrinterOptions, 'name' | 'responsive'>): void {
    Object.assign(this.options, change)
    if ('loadedLabel' in change) this.#reportLoadedLabel()
    if (change.batteryPercent !== undefined) this.#answer(PHOMEMO_QUERY.battery)
    if (change.paperOut !== undefined) this.#answer(PHOMEMO_QUERY.paper)
    if (change.coverOpen !== undefined) this.#answer(PHOMEMO_QUERY.cover)
    this.#confirmPages()
  }

  simulateDisconnect(): void {
    this.handleLinkLost()
  }

  /** Sends raw bytes to the driver, as a notification would. */
  simulateData(...data: number[]): void {
    if (this.state === 'connected' && this.canReceive) this.emitData(Uint8Array.from(data))
  }

  protected async open(): Promise<void> {
    // A lost link does not switch the printer off: it may still wait for the rest of an image.
    if (this.options.forgetsOnDisconnect) this.#decoder = new PrintStreamDecoder()
    this.#unconfirmed = 0
  }

  protected async close(): Promise<void> {}

  protected async writeChunk(chunk: Bytes): Promise<void> {
    this.#received.push(chunk)
    for (const item of this.#decoder.push(chunk)) {
      if (item.type === 'query') {
        // Real answers arrive asynchronously, too.
        queueMicrotask(() => this.#answer(item.query))
      } else if (item.type === 'page') {
        if (this.pages.length === this.options.disconnectAfterPages) {
          this.options.disconnectAfterPages = undefined
          this.handleLinkLost()
          return
        }
        this.pages.push(item.page)
        this.#pageListeners.emit(item.page)
        void this.#print()
      }
    }
  }

  async #print(): Promise<void> {
    const link = this.link.signal
    await delay(this.options.printMs ?? 0)
    if (link.aborted) return
    this.#unconfirmed++
    this.#confirmPages()
    if (this.pages.length === this.options.paperOutAfterPages) {
      this.options.paperOutAfterPages = undefined
      this.simulate({ paperOut: true })
    }
  }

  /** Pages wait for paper and a closed cover, then come out. */
  #confirmPages(): void {
    if (this.options.paperOut || this.options.coverOpen) return
    for (; this.#unconfirmed > 0; this.#unconfirmed--) this.simulateData(0x1a, 0x0f, 0x0c)
  }

  /** Zeros mean that the size is not known any more. */
  #reportLoadedLabel(): void {
    const { widthMm = 0, heightMm = 0 } = this.options.loadedLabel ?? {}
    const width = Math.round(widthMm * 10)
    const height = Math.round(heightMm * 10)
    this.simulateData(0x1a, 0xfe, width & 0xff, width >> 8, height & 0xff, height >> 8)
  }

  #answer(query: number): void {
    const { batteryPercent = 0, paperOut = false, coverOpen = false } = this.options
    if (query === PHOMEMO_QUERY.firmware) this.simulateData(0x1a, 0x07, 1, 0, 0)
    if (query === PHOMEMO_QUERY.battery) this.simulateData(0x1a, 0x04, batteryPercent)
    if (query === PHOMEMO_QUERY.cover) this.simulateData(0x1a, 0x05, coverOpen ? 0x99 : 0x98)
    if (query === PHOMEMO_QUERY.paper) {
      if (this.options.loadedLabel) this.#reportLoadedLabel()
      this.simulateData(0x1a, 0x06, paperOut ? 0x88 : 0x89)
    }
  }
}
