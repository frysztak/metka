/** Stores the resolution in a PNG file, so that other programs print it at the right size. */
import { MM_PER_INCH } from '../units'

/** Signature (8) and IHDR chunk (4 length + 4 type + 13 data + 4 CRC). `pHYs` may follow it. */
const IHDR_END = 33

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function setPngResolution(png: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(21)
  const view = new DataView(chunk.buffer)
  const dotsPerMetre = Math.round((dpi / MM_PER_INCH) * 1000)
  view.setUint32(0, 9)
  chunk.set(new TextEncoder().encode('pHYs'), 4)
  view.setUint32(8, dotsPerMetre)
  view.setUint32(12, dotsPerMetre)
  chunk[16] = 1
  view.setUint32(17, crc32(chunk.subarray(4, 17)))
  const result = new Uint8Array(png.length + chunk.length)
  result.set(png.subarray(0, IHDR_END))
  result.set(chunk, IHDR_END)
  result.set(png.subarray(IHDR_END), IHDR_END + chunk.length)
  return result
}
