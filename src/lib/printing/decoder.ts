import { type Bitmap1, createBitmap } from './bitmap'
import type { Bytes, MediaType } from './types'
import { concatBytes } from './util'

/** Values as sent to the printer, in its native units. */
export interface DecodedParams {
  /** `ESC N 0D n` */
  speed?: number
  /** `ESC N 04 n` */
  density?: number
  /** `1F 11 0A|0B|26` */
  mediaType?: MediaType
  /** `GS | n` */
  escPosDensity?: number
  /** Second parameter of `ESC 7` */
  heatTime?: number
  /** `ESC a n` */
  justification?: number
  /** `ESC d n`, summed up */
  feedLines?: number
}

export interface DecodedPage {
  /** All raster blocks of the page joined together. */
  bitmap: Bitmap1
  params: DecodedParams
  /** Number of `GS v 0` blocks. More than one makes an M220 start a new label. */
  blocks: number
}

export type DecodedItem =
  | { type: 'page'; page: DecodedPage }
  /** `1F 11 nn` status query */
  | { type: 'query'; query: number }
  /** A byte that is not part of any known command. A healthy job has none. */
  | { type: 'unknown'; byte: number }

const MEDIA: Readonly<Record<number, MediaType>> = {
  0x0a: 'gap',
  0x0b: 'continuous',
  0x26: 'black-mark',
}

/** `1F 11 nn` commands that carry one parameter byte. */
const US11_WITH_PARAMETER = new Set([0x02, 0x24, 0x35, 0x37])

/** Total length of the command at the start of `buffer`, `null` if more bytes are needed, 0 if unknown. */
function commandLength(buffer: readonly number[]): number | null {
  const [first, second, third] = buffer
  if (first !== 0x1b && first !== 0x1d && first !== 0x1f && first !== 0x10) return 0
  if (second === undefined) return null
  if (first === 0x1b) {
    if (second === 0x40) return 2
    if (second === 0x61 || second === 0x64 || second === 0x4a || second === 0x33) return 3
    if (second === 0x4e) return 4
    if (second === 0x37) return 5
    return 0
  }
  if (first === 0x1d) return second === 0x76 ? 8 : second === 0x7c ? 3 : 0
  if (first === 0x1f) {
    if (second === 0xf0) return 4
    if (second !== 0x11) return 0
    return third === undefined ? null : US11_WITH_PARAMETER.has(third) ? 4 : 3
  }
  return second === 0xff ? 4 : 0
}

/**
 * Turns the byte stream of the Phomemo and ESC/POS raster drivers back into pages. Works
 * incrementally, however the stream is chunked. Used by VirtualTransport and round-trip tests.
 */
export class PrintStreamDecoder {
  #command: number[] = []
  #raster: { stride: number; data: Bytes; filled: number } | null = null
  #blocks: { stride: number; data: Bytes }[] = []
  #params: DecodedParams = {}

  /** Whether the printer would take the next byte as image data. */
  get insideRaster(): boolean {
    return this.#raster !== null
  }

  push(chunk: Uint8Array): DecodedItem[] {
    const items: DecodedItem[] = []
    let i = 0
    while (i < chunk.length) {
      if (this.#raster) {
        const { data, filled, stride } = this.#raster
        const part = chunk.subarray(i, i + data.length - filled)
        data.set(part, filled)
        this.#raster.filled += part.length
        i += part.length
        if (this.#raster.filled === data.length) {
          this.#blocks.push({ stride, data })
          this.#raster = null
        }
        continue
      }
      this.#command.push(chunk[i++] ?? 0)
      const length = commandLength(this.#command)
      if (length === 0) {
        items.push(...this.#command.map((byte) => ({ type: 'unknown' as const, byte })))
        this.#command = []
      } else if (length === this.#command.length) {
        this.#execute(this.#command, items)
        this.#command = []
      }
    }
    return items
  }

  #execute(command: readonly number[], items: DecodedItem[]): void {
    const [first = 0, second = 0, third = 0, fourth = 0] = command
    if (first === 0x1b && second === 0x40) this.#endPage(items)
    else if (first === 0x1b && second === 0x61) this.#params.justification = third
    else if (first === 0x1b && second === 0x37) this.#params.heatTime = fourth
    else if (first === 0x1d && second === 0x7c) this.#params.escPosDensity = third
    else if (first === 0x1b && second === 0x4e && third === 0x0d) this.#params.speed = fourth
    else if (first === 0x1b && second === 0x4e && third === 0x04) this.#params.density = fourth
    else if (first === 0x1b && (second === 0x64 || second === 0x4a)) {
      if (second === 0x64) this.#params.feedLines = (this.#params.feedLines ?? 0) + third
      this.#endPage(items)
    } else if (first === 0x1f && second === 0xf0) {
      if (third === 0x03) this.#endPage(items)
    } else if (first === 0x1f && second === 0x11 && command.length === 3) {
      const media = MEDIA[third]
      if (media) this.#params.mediaType = media
      else items.push({ type: 'query', query: third })
    } else if (first === 0x1d && second === 0x76) {
      const stride = (command[4] ?? 0) | ((command[5] ?? 0) << 8)
      const height = (command[6] ?? 0) | ((command[7] ?? 0) << 8)
      if (stride * height > 0)
        this.#raster = { stride, data: new Uint8Array(stride * height), filled: 0 }
    }
  }

  #endPage(items: DecodedItem[]): void {
    if (this.#blocks.length === 0) return
    const stride = Math.max(...this.#blocks.map((block) => block.stride))
    const height = this.#blocks.reduce((sum, block) => sum + block.data.length / block.stride, 0)
    const bitmap = createBitmap(stride * 8, height)
    let y = 0
    for (const block of this.#blocks) {
      for (let offset = 0; offset < block.data.length; offset += block.stride) {
        bitmap.data.set(block.data.subarray(offset, offset + block.stride), y++ * stride)
      }
    }
    items.push({
      type: 'page',
      page: { bitmap, params: this.#params, blocks: this.#blocks.length },
    })
    this.#blocks = []
    this.#params = {}
  }
}

/** Decodes a complete recording. */
export function decodePrintStream(data: Uint8Array | Iterable<Uint8Array>): {
  pages: DecodedPage[]
  unknownBytes: number
} {
  const decoder = new PrintStreamDecoder()
  const items = decoder.push(data instanceof Uint8Array ? data : concatBytes(data))
  return {
    pages: items.flatMap((item) => (item.type === 'page' ? [item.page] : [])),
    unknownBytes: items.filter((item) => item.type === 'unknown').length,
  }
}
