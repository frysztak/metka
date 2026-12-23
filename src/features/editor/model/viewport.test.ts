import { describe, expect, test } from 'bun:test'
import {
  clampView,
  fitView,
  getGridStep,
  getInitialMaxScale,
  getNextScale,
  getRulerScale,
  MAX_SCALE,
  toCanvasPoint,
  toLabelPoint,
  toPercent,
  zoomAt,
} from './viewport'

const label = { width: 50, height: 30 }
const canvas = { width: 900, height: 800 }
const insets = { top: 80, right: 50, bottom: 70, left: 50 }

describe('viewport', () => {
  test('fits and centres the label in the free space', () => {
    const view = fitView(label, canvas, insets)
    expect(view).toEqual({ scale: 16, x: 50, y: 80 + (650 - 480) / 2 })
    expect(fitView(label, canvas, insets, getInitialMaxScale(label)).scale).toBe(10)
    expect(getInitialMaxScale({ width: 24, height: 12 })).toBe(20)
  })

  test('zooming keeps the point under the pointer', () => {
    const view = fitView(label, canvas, insets)
    const pointer = { x: 333, y: 222 }
    const zoomed = zoomAt(view, 40, pointer)
    const [before, after] = [toLabelPoint(view, pointer), toLabelPoint(zoomed, pointer)]
    expect(after.x).toBeCloseTo(before.x, 9)
    expect(after.y).toBeCloseTo(before.y, 9)
    expect(toCanvasPoint(zoomed, after).x).toBeCloseTo(333, 9)
    expect(zoomAt(view, 1e6, pointer).scale).toBe(MAX_SCALE)
  })

  test('steps through round zoom levels', () => {
    expect(toPercent(getNextScale(10, 1))).toBe(125)
    expect(toPercent(getNextScale(10, -1))).toBe(75)
    expect(toPercent(getNextScale(11, -1))).toBe(100)
    expect(toPercent(getNextScale(MAX_SCALE, 1))).toBe(1000)
  })

  test('never loses the label', () => {
    const lost = clampView({ scale: 10, x: 5000, y: -5000 }, label, canvas)
    expect(lost).toEqual({ scale: 10, x: 852, y: 48 - 300 })
  })

  test('ruler numbers and grid dots stay readable at every zoom', () => {
    for (const units of ['mm', 'in'] as const) {
      for (let scale = 0.5; scale <= MAX_SCALE; scale *= 1.3) {
        const { tick, labelEvery } = getRulerScale(scale, units)
        expect(tick * scale).toBeGreaterThanOrEqual(4)
        expect(tick * labelEvery * scale).toBeGreaterThanOrEqual(60)
        expect(getGridStep(scale) * scale).toBeGreaterThanOrEqual(14)
      }
    }
    expect(getRulerScale(10, 'mm')).toEqual({ tick: 1, labelEvery: 10, unitsPerTick: 1 })
  })
})
