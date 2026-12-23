/** Boxes, rotation, hit testing and resizing. All lengths in mm, all angles in degrees clockwise. */
import { type LabelDefinition, type LabelElement, RANGES } from './schema'
import { getCanvasSize } from './size'

export interface Point {
  x: number
  y: number
}

export interface Rect extends Point {
  width: number
  height: number
}

/** A rectangle rotated around its centre. Every element is one. */
export interface Box extends Rect {
  rotation: number
}

export const MIN_ELEMENT_SIZE = 0.5
const MAX_ELEMENT_SIZE = RANGES.side[1]
/** An element can be dragged over the edge, but this much of it stays reachable. */
const MIN_VISIBLE = 2

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/** Removes floating point noise; a micrometre is far below any printer's resolution. */
export const roundMm = (mm: number) => Math.round(mm * 1000) / 1000 + 0

export function normalizeRotation(degrees: number): number {
  const rotation = (((degrees % 360) + 360) % 360) + 0
  // Rounding may produce exactly 360 again.
  return Math.round(rotation * 100) / 100 === 360 ? 0 : Math.round(rotation * 100) / 100
}

export function rotateVector({ x, y }: Point, degrees: number): Point {
  // Exact for right angles, so that axis-aligned boxes stay free of rounding errors.
  const quarter = normalizeRotation(degrees) / 90
  if (Number.isInteger(quarter)) {
    if (quarter === 1) return { x: -y + 0, y: x }
    if (quarter === 2) return { x: -x + 0, y: -y + 0 }
    if (quarter === 3) return { x: y, y: -x + 0 }
    return { x, y }
  }
  const radians = (degrees * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

export function getCenter(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

/** Position of a point given in fractions of the box (0,0 = top left, 1,1 = bottom right). */
export function getBoxPoint(box: Box, fx: number, fy: number): Point {
  const center = getCenter(box)
  const offset = rotateVector(
    { x: (fx - 0.5) * box.width, y: (fy - 0.5) * box.height },
    box.rotation,
  )
  return { x: center.x + offset.x, y: center.y + offset.y }
}

/** Top left, top right, bottom right, bottom left. */
export function getCorners(box: Box): [Point, Point, Point, Point] {
  return [
    getBoxPoint(box, 0, 0),
    getBoxPoint(box, 1, 0),
    getBoxPoint(box, 1, 1),
    getBoxPoint(box, 0, 1),
  ]
}

/** Smallest unrotated rectangle around the rotated box. */
export function getBounds(box: Box): Rect {
  const corners = getCorners(box)
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

export function getUnionBounds(boxes: readonly Box[]): Rect | null {
  if (boxes.length === 0) return null
  const bounds = boxes.map(getBounds)
  const x = Math.min(...bounds.map((b) => b.x))
  const y = Math.min(...bounds.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...bounds.map((b) => b.x + b.width)) - x,
    height: Math.max(...bounds.map((b) => b.y + b.height)) - y,
  }
}

export function isPointInBox(box: Box, point: Point, tolerance = 0): boolean {
  const center = getCenter(box)
  const local = rotateVector({ x: point.x - center.x, y: point.y - center.y }, -box.rotation)
  return (
    Math.abs(local.x) <= box.width / 2 + tolerance &&
    Math.abs(local.y) <= box.height / 2 + tolerance
  )
}

/**
 * Topmost element at a point, ignoring hidden ones. `tolerance` makes thin lines easier to hit.
 * Locked elements are skipped unless asked for.
 */
export function hitTest(
  elements: readonly LabelElement[],
  point: Point,
  options: { tolerance?: number; includeLocked?: boolean } = {},
): LabelElement | null {
  return (
    elements.findLast(
      (element) =>
        !element.hidden &&
        (options.includeLocked || !element.locked) &&
        isPointInBox(element, point, options.tolerance),
    ) ?? null
  )
}

/** Elements touched by a selection rectangle (compares bounding boxes). */
export function getElementsInRect(elements: readonly LabelElement[], rect: Rect): LabelElement[] {
  return elements.filter((element) => {
    if (element.hidden || element.locked) return false
    const b = getBounds(element)
    return (
      b.x <= rect.x + rect.width &&
      b.x + b.width >= rect.x &&
      b.y <= rect.y + rect.height &&
      b.y + b.height >= rect.y
    )
  })
}

/** Limits a movement so that a part of `bounds` stays on the label. */
export function clampMove(label: LabelDefinition, bounds: Rect, dx: number, dy: number): Point {
  const canvas = getCanvasSize(label)
  const visibleX = Math.min(MIN_VISIBLE, bounds.width)
  const visibleY = Math.min(MIN_VISIBLE, bounds.height)
  return {
    x: clamp(bounds.x + dx, visibleX - bounds.width, canvas.width - visibleX) - bounds.x,
    y: clamp(bounds.y + dy, visibleY - bounds.height, canvas.height - visibleY) - bounds.y,
  }
}

export const resizeHandles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type ResizeHandle = (typeof resizeHandles)[number]

/** Where a handle sits, in fractions of the box. */
export const handlePositions: Record<ResizeHandle, readonly [fx: number, fy: number]> = {
  nw: [0, 0],
  n: [0.5, 0],
  ne: [1, 0],
  e: [1, 0.5],
  se: [1, 1],
  s: [0.5, 1],
  sw: [0, 1],
  w: [0, 0.5],
}

/** Changes the size while one point of the box (in fractions, before = after) stays in place. */
export function resizeAround(
  box: Box,
  width: number,
  height: number,
  [fx, fy]: readonly [fx: number, fy: number],
): Rect {
  const anchor = getBoxPoint(box, fx, fy)
  const offset = rotateVector({ x: (0.5 - fx) * width, y: (0.5 - fy) * height }, box.rotation)
  return {
    x: roundMm(anchor.x + offset.x - width / 2),
    y: roundMm(anchor.y + offset.y - height / 2),
    width: roundMm(width),
    height: roundMm(height),
  }
}

/** New box after dragging `handle` to `point`; the opposite side stays in place, also when rotated. */
export function resizeToPoint(
  box: Box,
  handle: ResizeHandle,
  point: Point,
  options: { keepAspect?: boolean; minSize?: number } = {},
): Rect {
  const minSize = options.minSize ?? MIN_ELEMENT_SIZE
  const [fx, fy] = handlePositions[handle]
  const anchor = [1 - fx, 1 - fy] as const
  const from = getBoxPoint(box, ...anchor)
  const local = rotateVector({ x: point.x - from.x, y: point.y - from.y }, -box.rotation)
  let width = fx === 0.5 ? box.width : Math.max(minSize, fx === 1 ? local.x : -local.x)
  let height = fy === 0.5 ? box.height : Math.max(minSize, fy === 1 ? local.y : -local.y)
  if (options.keepAspect) {
    const scale = Math.max(
      fx === 0.5 ? 0 : width / box.width,
      fy === 0.5 ? 0 : height / box.height,
      minSize / Math.min(box.width, box.height),
    )
    const limited = Math.min(scale, MAX_ELEMENT_SIZE / Math.max(box.width, box.height))
    width = box.width * limited
    height = box.height * limited
  }
  // Here rather than afterwards, so that the opposite side stays in place.
  width = Math.min(width, MAX_ELEMENT_SIZE)
  height = Math.min(height, MAX_ELEMENT_SIZE)
  return resizeAround(box, width, height, anchor)
}

/** Rotation that makes the handle above the box point at `point`, optionally snapped to steps. */
export function rotationToPoint(box: Box, point: Point, step = 0): number {
  const center = getCenter(box)
  const degrees = (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI + 90
  return normalizeRotation(step > 0 ? Math.round(degrees / step) * step : Math.round(degrees))
}
