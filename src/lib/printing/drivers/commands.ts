import { type Bitmap1, sliceRows } from '../bitmap'
import type { Bytes, EncodedSegment, PrintSpeed } from '../types'
import { clamp } from '../util'

export const ESC = 0x1b
export const GS = 0x1d
export const US = 0x1f

export function bytes(...values: number[]): Bytes {
  return Uint8Array.from(values)
}

/** Raster data is yielded in pieces of this size, so a job can pause or stop between them. */
const RASTER_PIECE = 1024

/** `GS v 0 m xL xH yL yH`: raster bit image, 16-bit little-endian width in bytes and height in dots. */
export function rasterHeader(bitmap: Bitmap1): Bytes {
  const { stride, height } = bitmap
  return bytes(GS, 0x76, 0x30, 0, stride & 0xff, stride >> 8, height & 0xff, height >> 8)
}

export function* encodeRaster(bitmap: Bitmap1, maxRows: number): Generator<EncodedSegment> {
  for (const band of sliceRows(bitmap, maxRows)) {
    yield { kind: 'raster-header', bytes: rasterHeader(band), rasterBytes: band.data.length }
    for (let i = 0; i < band.data.length; i += RASTER_PIECE) {
      yield { kind: 'raster', bytes: band.data.subarray(i, i + RASTER_PIECE) }
    }
  }
}

/** The 1-10 scale the UI shows, for every driver that supports density. */
export const DENSITY_SCALE = { min: 1, max: 10, default: 6 } as const

/** Maps the 1-10 UI scale linearly to a printer's native range. */
export function nativeDensity(density: number | undefined, min: number, max: number): number {
  const position =
    clamp(density ?? DENSITY_SCALE.default, DENSITY_SCALE.min, DENSITY_SCALE.max) -
    DENSITY_SCALE.min
  return Math.round(min + (position * (max - min)) / (DENSITY_SCALE.max - DENSITY_SCALE.min))
}

/** The setting that leads to a native density, to show what a printer was sent. */
export function fromNativeDensity(native: number, min = 1, max = 15): number {
  const range = DENSITY_SCALE.max - DENSITY_SCALE.min
  return Math.round(DENSITY_SCALE.min + ((native - min) * range) / (max - min))
}

export function printMs(
  bitmap: Bitmap1,
  dpi: number,
  mmPerSecond: Record<PrintSpeed, number>,
  speed: PrintSpeed,
): number {
  return Math.round(((bitmap.height * 25.4) / dpi / mmPerSecond[speed]) * 1000)
}
