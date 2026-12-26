import { describe, expect, test } from 'bun:test'
import {
  type Bitmap1,
  bitmapToRgba,
  createBitmap,
  dotsToMm,
  fitToHead,
  getDot,
  mmToDots,
  prepareBitmap,
  type RgbaImage,
  rotateBitmap,
  setDot,
  shiftRows,
  sliceRows,
} from './bitmap'
import { rasterize, toGrayscale } from './dither'
import { phomemoM220 } from './drivers/phomemo-m'
import { createTestPattern } from './test-pattern'

/** "#" is black, anything else white. */
export function fromRows(...rows: string[]): Bitmap1 {
  const bitmap = createBitmap(rows[0]?.length ?? 0, rows.length)
  rows.forEach((row, y) => [...row].forEach((char, x) => char === '#' && setDot(bitmap, x, y)))
  return bitmap
}

export function toRows(bitmap: Bitmap1): string[] {
  return Array.from({ length: bitmap.height }, (_row, y) =>
    Array.from({ length: bitmap.width }, (_dot, x) => (getDot(bitmap, x, y) ? '#' : '.')).join(''),
  )
}

function grayImage(width: number, values: number[]): RgbaImage {
  return {
    width,
    height: values.length / width,
    data: Uint8ClampedArray.from(values.flatMap((v) => [v, v, v, 255])),
  }
}

describe('units', () => {
  test('203 dpi', () => {
    expect(mmToDots(40, 203)).toBe(320)
    expect(mmToDots(50, 203)).toBe(400)
    expect(dotsToMm(203, 203)).toBeCloseTo(25.4)
  })
})

describe('bitmap', () => {
  test('packs the leftmost dot into the most significant bit and pads rows with 0', () => {
    const bitmap = fromRows('#........#', '.#.......#')
    expect(bitmap.stride).toBe(2)
    expect([...bitmap.data]).toEqual([0x80, 0x40, 0x40, 0x40])
  })

  test('rotates clockwise', () => {
    const bitmap = fromRows('##.', '..#')
    expect(toRows(rotateBitmap(bitmap, 90))).toEqual(['.#', '.#', '#.'])
    expect(toRows(rotateBitmap(bitmap, 180))).toEqual(['#..', '.##'])
    expect(toRows(rotateBitmap(bitmap, 270))).toEqual(['.#', '#.', '#.'])
    expect(toRows(rotateBitmap(rotateBitmap(bitmap, 90), 270))).toEqual(toRows(bitmap))
  })

  test('aligns narrow bitmaps to the head', () => {
    const bitmap = fromRows('##')
    expect(toRows(fitToHead(bitmap, 6, 'left'))).toEqual(['##....'])
    expect(toRows(fitToHead(bitmap, 6, 'center'))).toEqual(['..##..'])
    expect(toRows(fitToHead(bitmap, 6, 'right'))).toEqual(['....##'])
    expect(toRows(fitToHead(bitmap, 6, 'center', 1))).toEqual(['...##.'])
    expect(toRows(fitToHead(bitmap, 6, 'none'))).toEqual(['##'])
  })

  test('whole-byte offsets take the fast path with the same result', () => {
    const bitmap = fromRows('#.#.#.##', '########')
    expect(toRows(fitToHead(bitmap, 24, 'center'))).toEqual([
      '........#.#.#.##........',
      '........########........',
    ])
  })

  test('crops bitmaps wider than the head', () => {
    const bitmap = fromRows('#.##.#')
    expect(toRows(fitToHead(bitmap, 4, 'center'))).toEqual(['.##.'])
    expect(toRows(fitToHead(bitmap, 4, 'none'))).toEqual(['.##.'])
    expect(toRows(fitToHead(bitmap, 4, 'left'))).toEqual(['#.##'])
    expect(toRows(fitToHead(bitmap, 4, 'right'))).toEqual(['##.#'])
  })

  test('shifts rows without changing the height', () => {
    const bitmap = fromRows('#..', '.#.', '..#')
    expect(toRows(shiftRows(bitmap, 1))).toEqual(['...', '#..', '.#.'])
    expect(toRows(shiftRows(bitmap, -1))).toEqual(['.#.', '..#', '...'])
    expect(toRows(shiftRows(bitmap, 5))).toEqual(['...', '...', '...'])
    expect(toRows(shiftRows(bitmap, -5))).toEqual(['...', '...', '...'])
    expect(shiftRows(bitmap, 0)).toBe(bitmap)
  })

  test('applies both shifts in the raster of the printer', () => {
    const { capabilities } = phomemoM220
    const label = createBitmap(320, 240)
    setDot(label, 4, 4)
    const shifts = { offsetXMm: 0.35, offsetYMm: 0.6 }
    const gap = prepareBitmap(label, capabilities, { ...shifts, mediaType: 'gap' })
    expect([gap.width, gap.height]).toEqual([576, 240])
    expect(getDot(gap, 256 + 4 + 3, 4 + 5)).toBe(true)
    // Continuous media have no edge to line up with, and the end must not be cut off.
    const tape = prepareBitmap(label, capabilities, { ...shifts, mediaType: 'continuous' })
    expect(getDot(tape, 256 + 4 + 3, 4)).toBe(true)
  })

  test('slices rows', () => {
    const bitmap = createBitmap(8, 600)
    expect(sliceRows(bitmap, 255).map((band) => [band.height, band.data.length])).toEqual([
      [255, 255],
      [255, 255],
      [90, 90],
    ])
  })

  test('rejects impossible sizes', () => {
    expect(() => createBitmap(0, 5)).toThrow('Invalid bitmap size')
  })

  test('converts to RGBA', () => {
    expect([...bitmapToRgba(fromRows('#.')).data]).toEqual([0, 0, 0, 255, 255, 255, 255, 255])
  })
})

describe('rasterize', () => {
  test('weights colours and treats transparency as white', () => {
    const image = {
      width: 3,
      height: 1,
      data: Uint8ClampedArray.of(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0),
    }
    const [red, green, transparent] = toGrayscale(image)
    expect(red).toBeCloseTo(76.245, 2)
    expect(green).toBeCloseTo(149.685, 2)
    expect(transparent).toBe(255)
  })

  test('threshold', () => {
    expect(toRows(rasterize(grayImage(4, [0, 127, 128, 255])))).toEqual(['##..'])
    expect(toRows(rasterize(grayImage(4, [0, 127, 128, 255]), { threshold: 200 }))).toEqual([
      '###.',
    ])
  })

  test('Floyd-Steinberg, computed by hand', () => {
    // 100 -> black, error 100: right gets 43.75 -> 143.75 white, error -111.25.
    // Row 2: left 100 + 100*5/16 - 111.25*3/16 = 110.39 -> black, error 110.39;
    // right 100 + 100*1/16 - 111.25*5/16 + 110.39*7/16 = 119.78 -> black.
    expect(
      toRows(rasterize(grayImage(2, [100, 100, 100, 100]), { algorithm: 'floyd-steinberg' })),
    ).toEqual(['#.', '##'])
  })

  test('Atkinson, computed by hand', () => {
    // 120 -> black, +15 each: 135 -> white, -15 each: 120+15-15 = 120 -> black.
    expect(toRows(rasterize(grayImage(3, [120, 120, 120]), { algorithm: 'atkinson' }))).toEqual([
      '#.#',
    ])
  })

  test.each(['floyd-steinberg', 'atkinson'] as const)(
    '%s keeps black, white and the average of mid-gray',
    (algorithm) => {
      expect(toRows(rasterize(grayImage(2, [0, 0, 255, 255]), { algorithm }))).toEqual(['##', '..'])
      const dithered = rasterize(grayImage(64, Array<number>(64 * 64).fill(128)), { algorithm })
      const black = toRows(dithered).join('').split('#').length - 1
      expect(black / (64 * 64)).toBeGreaterThan(0.45)
      expect(black / (64 * 64)).toBeLessThan(0.55)
    },
  )

  test('rejects data of the wrong size', () => {
    expect(() => rasterize({ width: 2, height: 2, data: new Uint8ClampedArray(4) })).toThrow(
      'Expected 16 RGBA bytes',
    )
  })
})

test('test pattern has a tick every millimetre, longer ones at 5 and 10', () => {
  const pattern = createTestPattern(576, 240, 203)
  const dotAt = (mm: number, heightMm: number) =>
    getDot(pattern, mmToDots(mm, 203), mmToDots(heightMm, 203))
  expect([dotAt(41, 1), dotAt(41, 3)]).toEqual([true, false])
  expect([dotAt(45, 3), dotAt(45, 5)]).toEqual([true, false])
  expect(dotAt(40, 5)).toBe(true)
})
