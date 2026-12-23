/** Helpers for unit tests of label code, which run without a canvas. */
import type { TextMeasurer } from './render/text-layout'
import type { Pixels } from './render/monochrome'

/** Every character is half an em wide. */
export const fakeMeasurer: TextMeasurer = {
  width: (text) => text.length * 0.5,
  metrics: () => ({ ascent: 0.9, descent: 0.3 }),
}

/** White raster with black rectangles, enlarged by `zoom` like a scanner would see it. */
export function rasterizeRects(
  width: number,
  height: number,
  rects: readonly (readonly [number, number, number, number])[],
  zoom = 3,
): Pixels {
  const w = width * zoom
  const data = new Uint8ClampedArray(w * height * zoom * 4).fill(255)
  for (const [x, y, rw, rh] of rects) {
    for (let row = y * zoom; row < (y + rh) * zoom; row++) {
      for (let column = x * zoom; column < (x + rw) * zoom; column++) {
        data.fill(0, (row * w + column) * 4, (row * w + column) * 4 + 3)
      }
    }
  }
  return { width: w, height: height * zoom, data }
}
