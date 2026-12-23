import type { MonochromeMode } from '../schema'

/** Structurally compatible with `ImageData` and with the printing library's `RgbaImage`. */
export interface Pixels {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray<ArrayBuffer>
}

export interface MonochromeOptions {
  mode?: MonochromeMode
  /** 0-255, default 128. Darker pixels become black; in `dither` mode it shifts the brightness. */
  threshold?: number
  invert?: boolean
  /** Leaves pixels transparent that are mostly transparent, instead of making them white. */
  keepTransparency?: boolean
}

/** Converts to pure black and white in place. Transparent pixels count as white. */
export function toMonochrome(pixels: Pixels, options: MonochromeOptions = {}): void {
  const { mode = 'threshold', threshold = 128, invert = false, keepTransparency = false } = options
  const { width, height, data } = pixels
  const gray = new Float32Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    const at = i * 4
    const alpha = (data[at + 3] ?? 0) / 255
    const luminance =
      0.299 * (data[at] ?? 0) + 0.587 * (data[at + 1] ?? 0) + 0.114 * (data[at + 2] ?? 0)
    // With transparency kept, a half-transparent black edge pixel is a black one.
    const value = keepTransparency ? luminance : luminance * alpha + 255 * (1 - alpha)
    gray[i] = invert ? 255 - value : value
  }
  const shift = mode === 'dither' ? 128 - threshold : 0
  const limit = mode === 'dither' ? 128 : threshold
  const spread = (x: number, y: number, error: number) => {
    if (x < 0 || x >= width || y >= height) return
    const index = y * width + x
    gray[index] = (gray[index] ?? 0) + error
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const isTransparent = keepTransparency && (data[index * 4 + 3] ?? 0) < 128
      const value = (gray[index] ?? 255) + shift
      const output = value < limit ? 0 : 255
      // One by one: `fill` or `set` for each pixel is several times slower.
      data[index * 4] = output
      data[index * 4 + 1] = output
      data[index * 4 + 2] = output
      data[index * 4 + 3] = isTransparent ? 0 : 255
      if (mode === 'dither' && !isTransparent) {
        // Floyd-Steinberg. `shift` is added again for every pixel, so it must not be spread.
        const error = (Math.min(255, Math.max(0, value)) - output) / 16
        spread(x + 1, y, error * 7)
        spread(x - 1, y + 1, error * 3)
        spread(x, y + 1, error * 5)
        spread(x + 1, y + 1, error)
      }
    }
  }
}

/** Gives the white of a black and white image another colour, e.g. that of paper. In place. */
export function tintWhite(pixels: Pixels, color: readonly [number, number, number]): void {
  const { data, width, height } = pixels
  // Whole pixels at once. Both sides are in the byte order of this machine.
  const words = new Uint32Array(data.buffer, data.byteOffset, width * height)
  const [tint = 0] = new Uint32Array(new Uint8Array([...color, 255]).buffer)
  for (let i = 0; i < words.length; i++) if (words[i] === 0xffffffff) words[i] = tint
}

/** Turns an image clockwise. */
export function rotatePixels(pixels: Pixels, rotation: 0 | 90 | 180 | 270): Pixels {
  if (rotation === 0) return pixels
  const { width, height } = pixels
  const turned = rotation !== 180
  const source = new Uint32Array(pixels.data.buffer, pixels.data.byteOffset, width * height)
  const target = new Uint32Array(width * height)
  const targetWidth = turned ? height : width
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tx = rotation === 90 ? height - 1 - y : rotation === 180 ? width - 1 - x : y
      const ty = rotation === 90 ? x : rotation === 180 ? height - 1 - y : width - 1 - x
      target[ty * targetWidth + tx] = source[y * width + x] ?? 0
    }
  }
  return {
    width: targetWidth,
    height: turned ? width : height,
    data: new Uint8ClampedArray(target.buffer),
  }
}
