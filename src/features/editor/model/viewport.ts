/** Zoom and scroll position of the canvas, and what follows from them. Pure functions. */
import { type Point, type Rect, type Size, type UnitSystem } from '@/lib/label'

/** Where the label is on the canvas. In CSS pixels, relative to the canvas' top left corner. */
export interface View {
  /** Pixels per millimetre. */
  scale: number
  x: number
  y: number
}

/** Space around the label that toolbars and rulers need. */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

/** What is called 100 %: about one pixel for a dot of a common thermal printer. */
export const SCALE_100 = 10
export const MIN_SCALE = 0.5
export const MAX_SCALE = 100
/** Small labels are not opened tiny: they are at least this wide if there is room. */
const PREFERRED_SIDE = 480
/** This much of the label always stays on the canvas. */
const MIN_VISIBLE = 48

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

export const toPercent = (scale: number) => Math.round((scale / SCALE_100) * 100)

/** Puts the label in the middle of the free space, as large as it fits but not above `maxScale`. */
export function fitView(label: Size, canvas: Size, insets: Insets, maxScale = MAX_SCALE): View {
  const width = Math.max(1, canvas.width - insets.left - insets.right)
  const height = Math.max(1, canvas.height - insets.top - insets.bottom)
  const scale = clamp(
    Math.min(width / label.width, height / label.height, maxScale),
    MIN_SCALE,
    MAX_SCALE,
  )
  return {
    scale,
    x: insets.left + (width - label.width * scale) / 2,
    y: insets.top + (height - label.height * scale) / 2,
  }
}

/** The scale a label is opened with: 100 %, more for small ones. */
export function getInitialMaxScale(label: Size): number {
  return Math.max(SCALE_100, PREFERRED_SIDE / Math.max(label.width, label.height))
}

/** Changes the zoom while the given point of the canvas keeps showing the same spot. */
export function zoomAt(view: View, wantedScale: number, point: Point): View {
  const scale = clamp(wantedScale, MIN_SCALE, MAX_SCALE)
  const ratio = scale / view.scale
  return {
    scale,
    x: point.x - (point.x - view.x) * ratio,
    y: point.y - (point.y - view.y) * ratio,
  }
}

const ZOOM_STEPS = [5, 10, 25, 50, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1000]

/** The next round zoom level for the + and - buttons. */
export function getNextScale(scale: number, direction: 1 | -1): number {
  const percent = toPercent(scale)
  const next =
    direction === 1
      ? ZOOM_STEPS.find((step) => step > percent)
      : ZOOM_STEPS.findLast((step) => step < percent)
  return ((next ?? percent) / 100) * SCALE_100
}

function clampPosition(position: number, size: number, available: number): number {
  const visible = Math.min(MIN_VISIBLE, size, available)
  return clamp(position, visible - size, available - visible)
}

export function clampView(view: View, label: Size, canvas: Size): View {
  return {
    scale: view.scale,
    x: clampPosition(view.x, label.width * view.scale, canvas.width),
    y: clampPosition(view.y, label.height * view.scale, canvas.height),
  }
}

export function toLabelPoint(view: View, point: Point): Point {
  return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale }
}

export function toCanvasPoint(view: View, point: Point): Point {
  return { x: view.x + point.x * view.scale, y: view.y + point.y * view.scale }
}

export function getRect(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

const GRID_STEPS_MM = [0.5, 1, 2, 5, 10, 20, 50]

/** Distance of the grid dots in mm, so that they are neither crowded nor sparse on the screen. */
export function getGridStep(scale: number): number {
  return GRID_STEPS_MM.find((step) => step * scale >= 14) ?? 100
}

export interface RulerScale {
  /** Millimetres between two ticks. */
  tick: number
  /** Every so many ticks there is a number. */
  labelEvery: number
  /** Value of one tick in the unit shown. */
  unitsPerTick: number
}

const MM_PER_INCH = 25.4
const RULER_SCALES: Record<UnitSystem, readonly [unitsPerTick: number, labelEvery: number][]> = {
  mm: [
    [0.5, 2],
    [1, 5],
    [1, 10],
    [2, 10],
    [5, 10],
    [10, 10],
    [50, 2],
    [50, 4],
  ],
  in: [
    [1 / 16, 4],
    [1 / 16, 8],
    [1 / 8, 8],
    [1 / 4, 4],
    [1 / 2, 4],
    [1, 5],
  ],
}

export function getRulerScale(scale: number, units: UnitSystem): RulerScale {
  const unit = units === 'mm' ? 1 : MM_PER_INCH
  const candidates = RULER_SCALES[units].map(([unitsPerTick, labelEvery]) => ({
    tick: unitsPerTick * unit,
    labelEvery,
    unitsPerTick,
  }))
  const suitable = candidates.find(
    ({ tick, labelEvery }) => tick * scale >= 4 && tick * labelEvery * scale >= 60,
  )
  return suitable ?? candidates.at(-1) ?? { tick: 10, labelEvery: 10, unitsPerTick: 10 }
}
