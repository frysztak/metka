import { type Bitmap1, createBitmap, mmToDots, setDot } from './bitmap'

/** 3x5 digits, one octal digit per row. */
const DIGITS = [
  '75557',
  '26227',
  '71747',
  '71717',
  '55711',
  '74717',
  '74757',
  '71111',
  '75757',
  '75717',
] as const

function fillRect(bitmap: Bitmap1, x: number, y: number, width: number, height: number): void {
  for (let dy = 0; dy < height; dy++)
    for (let dx = 0; dx < width; dx++) setDot(bitmap, x + dx, y + dy)
}

function drawNumber(bitmap: Bitmap1, value: number, x: number, y: number, scale: number): void {
  ;[...String(value)].forEach((char, index) => {
    ;[...(DIGITS[Number(char)] ?? '')].forEach((row, dy) => {
      for (let dx = 0; dx < 3; dx++) {
        if (Number(row) & (4 >> dx))
          fillRect(bitmap, x + (index * 4 + dx) * scale, y + dy * scale, scale, scale)
      }
    })
  })
}

/**
 * A millimetre ruler across the whole width, numbered every 10 mm, above a
 * block of solid black and a checkerboard. Printed at full head width with
 * `headAlignment: "left"`, it shows which part of the head the label is under.
 */
export function createTestPattern(widthDots: number, heightDots: number, dpi: number): Bitmap1 {
  const bitmap = createBitmap(widthDots, heightDots)
  const mm = (value: number) => mmToDots(value, dpi)
  const scale = Math.max(1, Math.round(dpi / 70))
  for (let tick = 0; mm(tick) < widthDots; tick++) {
    const length = tick % 10 === 0 ? 6 : tick % 5 === 0 ? 4 : 2
    fillRect(bitmap, mm(tick), 0, tick % 10 === 0 ? 2 : 1, mm(length))
    if (tick % 10 === 0) drawNumber(bitmap, tick, mm(tick) + scale + 2, mm(4), scale)
  }
  const bandTop = mm(9)
  fillRect(bitmap, 0, bandTop, widthDots, mm(2))
  for (let y = bandTop + mm(3); y < Math.min(heightDots, bandTop + mm(6)); y++) {
    for (let x = y % 2; x < widthDots; x += 2) setDot(bitmap, x, y)
  }
  return bitmap
}
