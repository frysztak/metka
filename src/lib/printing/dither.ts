import { type Bitmap1, createBitmap, type RgbaImage, setDot } from './bitmap'
import { PrintError } from './errors'

export type DitherAlgorithm = 'threshold' | 'floyd-steinberg' | 'atkinson'

export interface RasterizeOptions {
  /** Default `threshold`: best for text, barcodes and QR codes. */
  algorithm?: DitherAlgorithm
  /** 0-255, default 128. Luminance below it is black. */
  threshold?: number
}

/** Luminance 0 (black) to 255 (white). Transparent pixels are composited on white. */
export function toGrayscale(image: RgbaImage): Float32Array {
  const count = image.width * image.height
  if (image.data.length !== count * 4) {
    throw new PrintError(
      'invalid-job',
      `Expected ${count * 4} RGBA bytes, got ${image.data.length}`,
    )
  }
  const gray = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const r = image.data[i * 4] ?? 0
    const g = image.data[i * 4 + 1] ?? 0
    const b = image.data[i * 4 + 2] ?? 0
    const alpha = (image.data[i * 4 + 3] ?? 0) / 255
    gray[i] = (0.299 * r + 0.587 * g + 0.114 * b) * alpha + 255 * (1 - alpha)
  }
  return gray
}

/** [dx, dy, share of the error] */
type Kernel = readonly (readonly [number, number, number])[]

const KERNELS: Record<DitherAlgorithm, Kernel> = {
  threshold: [],
  'floyd-steinberg': [
    [1, 0, 7 / 16],
    [-1, 1, 3 / 16],
    [0, 1, 5 / 16],
    [1, 1, 1 / 16],
  ],
  // Spreads only 6/8 of the error, which keeps highlights and shadows clean.
  atkinson: [
    [1, 0, 1 / 8],
    [2, 0, 1 / 8],
    [-1, 1, 1 / 8],
    [0, 1, 1 / 8],
    [1, 1, 1 / 8],
    [0, 2, 1 / 8],
  ],
}

export function rasterize(image: RgbaImage, options: RasterizeOptions = {}): Bitmap1 {
  const { width, height } = image
  const threshold = options.threshold ?? 128
  const kernel = KERNELS[options.algorithm ?? 'threshold']
  const out = createBitmap(width, height)
  const gray = toGrayscale(image)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = gray[y * width + x] ?? 255
      const black = value < threshold
      if (black) setDot(out, x, y)
      const error = value - (black ? 0 : 255)
      for (const [dx, dy, share] of kernel) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= width || ny >= height) continue
        const index = ny * width + nx
        gray[index] = (gray[index] ?? 0) + error * share
      }
    }
  }
  return out
}
