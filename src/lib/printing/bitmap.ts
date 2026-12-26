import { PrintError } from './errors'
import type { Bytes, DriverCapabilities, HeadAlignment, PrintSettings, Rotation } from './types'

/** Packed 1-bit image: rows top to bottom, most significant bit leftmost, 1 = black. */
export interface Bitmap1 {
  readonly width: number
  readonly height: number
  /** Bytes per row: `ceil(width / 8)`. Unused trailing bits are always 0. */
  readonly stride: number
  readonly data: Bytes
}

/** Structurally compatible with the DOM's `ImageData`. */
export interface RgbaImage {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

export function mmToDots(mm: number, dpi: number): number {
  return Math.round((mm * dpi) / 25.4)
}

export function dotsToMm(dots: number, dpi: number): number {
  return (dots * 25.4) / dpi
}

export function createBitmap(width: number, height: number): Bitmap1 {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new PrintError('invalid-job', `Invalid bitmap size ${width}x${height}`)
  }
  const stride = Math.ceil(width / 8)
  return { width, height, stride, data: new Uint8Array(stride * height) }
}

export function getDot(bitmap: Bitmap1, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= bitmap.width || y >= bitmap.height) return false
  return ((bitmap.data[y * bitmap.stride + (x >> 3)] ?? 0) & (0x80 >> (x & 7))) !== 0
}

export function setDot(bitmap: Bitmap1, x: number, y: number): void {
  if (x < 0 || y < 0 || x >= bitmap.width || y >= bitmap.height) return
  const index = y * bitmap.stride + (x >> 3)
  bitmap.data[index] = (bitmap.data[index] ?? 0) | (0x80 >> (x & 7))
}

export function rotateBitmap(bitmap: Bitmap1, rotation: Rotation): Bitmap1 {
  if (rotation === 0) return bitmap
  const { width, height } = bitmap
  const out = rotation === 180 ? createBitmap(width, height) : createBitmap(height, width)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!getDot(bitmap, x, y)) continue
      if (rotation === 90) setDot(out, height - 1 - y, x)
      else if (rotation === 180) setDot(out, width - 1 - x, height - 1 - y)
      else setDot(out, y, width - 1 - x)
    }
  }
  return out
}

/** Draws the bitmap on a white canvas `width` dots wide, shifted by `offsetX`; anything outside is cut off. */
export function placeOnCanvas(bitmap: Bitmap1, width: number, offsetX: number): Bitmap1 {
  if (offsetX === 0 && width === bitmap.width) return bitmap
  const out = createBitmap(width, bitmap.height)
  for (let y = 0; y < bitmap.height; y++) {
    if (offsetX >= 0 && offsetX % 8 === 0 && offsetX + bitmap.width <= width) {
      const row = bitmap.data.subarray(y * bitmap.stride, (y + 1) * bitmap.stride)
      out.data.set(row, y * out.stride + offsetX / 8)
      continue
    }
    for (let x = 0; x < bitmap.width; x++) {
      if (getDot(bitmap, x, y)) setDot(out, x + offsetX, y)
    }
  }
  return out
}

/**
 * Fits a bitmap to the print head. Narrower ones are padded according to
 * `alignment`; wider ones are cropped (evenly on both sides for `none` and `center`).
 */
export function fitToHead(
  bitmap: Bitmap1,
  headWidth: number,
  alignment: HeadAlignment,
  shift = 0,
): Bitmap1 {
  const slack = headWidth - bitmap.width
  if (alignment === 'none' && slack >= 0) return placeOnCanvas(bitmap, bitmap.width, shift)
  const base = alignment === 'left' ? 0 : alignment === 'right' ? slack : Math.floor(slack / 2)
  return placeOnCanvas(bitmap, headWidth, base + shift)
}

/**
 * Moves the content down by `offsetY` rows, up if negative. The height stays the same, because a longer
 * raster would run into the next label; what leaves the bitmap is cut off.
 */
export function shiftRows(bitmap: Bitmap1, offsetY: number): Bitmap1 {
  if (offsetY === 0) return bitmap
  const { width, height, stride, data } = bitmap
  const out = createBitmap(width, height)
  const rows = Math.max(0, height - Math.abs(offsetY))
  const from = Math.max(0, -offsetY) * stride
  if (rows > 0)
    out.data.set(data.subarray(from, from + rows * stride), Math.max(0, offsetY) * stride)
  return out
}

/** Turns an upright label bitmap into the raster a driver sends: rotation, head alignment, shifts. */
export function prepareBitmap(
  bitmap: Bitmap1,
  capabilities: DriverCapabilities,
  settings: PrintSettings = {},
): Bitmap1 {
  const { dpi } = capabilities
  const fitted = fitToHead(
    rotateBitmap(bitmap, capabilities.rotation),
    capabilities.headWidthDots,
    settings.headAlignment ?? capabilities.headAlignment,
    mmToDots(settings.offsetXMm ?? 0, dpi),
  )
  if (settings.mediaType === 'continuous') return fitted
  return shiftRows(fitted, mmToDots(settings.offsetYMm ?? 0, dpi))
}

/** Splits a bitmap into horizontal bands of at most `maxRows` rows. The bands share its memory. */
export function sliceRows(bitmap: Bitmap1, maxRows: number): Bitmap1[] {
  const bands: Bitmap1[] = []
  for (let y = 0; y < bitmap.height; y += maxRows) {
    const height = Math.min(maxRows, bitmap.height - y)
    const data = bitmap.data.subarray(y * bitmap.stride, (y + height) * bitmap.stride)
    bands.push({ width: bitmap.width, height, stride: bitmap.stride, data })
  }
  return bands
}

/** For previews: `ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0)`. */
export function bitmapToRgba(
  bitmap: Bitmap1,
): RgbaImage & { readonly data: Uint8ClampedArray<ArrayBuffer> } {
  const data = new Uint8ClampedArray(bitmap.width * bitmap.height * 4).fill(255)
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      if (getDot(bitmap, x, y))
        data.fill(0, (y * bitmap.width + x) * 4, (y * bitmap.width + x) * 4 + 3)
    }
  }
  return { width: bitmap.width, height: bitmap.height, data }
}
