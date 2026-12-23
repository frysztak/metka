import { getBounds, getUnionBounds, type Point, type Rect, roundMm } from './geometry'
import type { LabelDocument } from './schema'
import { getCanvasSize } from './size'

export type SnapSource = 'margin' | 'edge' | 'center' | 'element' | 'grid'

/** A line to show while snapped. `axis: 'x'` is a vertical line at `position` mm from the left. */
export interface SnapGuide {
  axis: 'x' | 'y'
  position: number
  source: SnapSource
}

export interface SnapOptions {
  /** Distance in mm; derive it from screen pixels: `6 / pixelsPerMm`. */
  threshold: number
  /** Grid spacing in mm. Omit to ignore the grid. */
  grid?: number
}

type Target = Omit<SnapGuide, 'axis'>

// When several lines are equally close, the earlier source wins.
const PRIORITY: readonly SnapSource[] = ['margin', 'center', 'edge', 'element', 'grid']

/** Everything elements can snap to on one axis, without the elements being moved. */
export function getSnapTargets(
  document: LabelDocument,
  excludedIds: readonly string[],
  axis: 'x' | 'y',
): Target[] {
  const canvas = getCanvasSize(document.label)
  const length = axis === 'x' ? canvas.width : canvas.height
  const { safeMargin } = document.label
  const targets: Target[] = [
    { position: safeMargin, source: 'margin' },
    { position: length - safeMargin, source: 'margin' },
    { position: length / 2, source: 'center' },
    { position: 0, source: 'edge' },
    { position: length, source: 'edge' },
  ]
  for (const element of document.elements) {
    if (element.hidden || excludedIds.includes(element.id)) continue
    const bounds = getBounds(element)
    const start = axis === 'x' ? bounds.x : bounds.y
    const size = axis === 'x' ? bounds.width : bounds.height
    for (const position of [start, start + size / 2, start + size]) {
      targets.push({ position, source: 'element' })
    }
  }
  return targets
}

/** The smallest shift that puts one of `values` on a target. */
function findSnap(values: readonly number[], targets: readonly Target[], options: SnapOptions) {
  let best: { delta: number; target: Target } | null = null
  const consider = (value: number, target: Target) => {
    const delta = target.position - value
    const distance = Math.abs(delta)
    if (distance > options.threshold) return
    const isBetter =
      !best ||
      distance < Math.abs(best.delta) - 1e-6 ||
      (distance < Math.abs(best.delta) + 1e-6 &&
        PRIORITY.indexOf(target.source) < PRIORITY.indexOf(best.target.source))
    if (isBetter) best = { delta, target }
  }
  for (const value of values) for (const target of targets) consider(value, target)
  // The grid is dense, so it would always be closer than anything else. Use it only as a fallback,
  // and only for the leading edge.
  if (!best && options.grid && values[0] !== undefined) {
    const position = Math.round(values[0] / options.grid) * options.grid
    consider(values[0], { position, source: 'grid' })
  }
  return best as { delta: number; target: Target } | null
}

/**
 * Corrects a movement so that an edge or the centre of the moved elements lands on a nearby line.
 * Pass the result to `moveElements`. `dx`, `dy` are relative to the positions in `document`.
 */
export function snapMove(
  document: LabelDocument,
  ids: readonly string[],
  dx: number,
  dy: number,
  options: SnapOptions,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const bounds = getUnionBounds(document.elements.filter((element) => ids.includes(element.id)))
  if (!bounds) return { dx, dy, guides: [] }
  const guides: SnapGuide[] = []
  const snapAxis = (axis: 'x' | 'y', start: number, size: number) => {
    const values = [start, start + size / 2, start + size]
    const snap = findSnap(values, getSnapTargets(document, ids, axis), options)
    if (snap) guides.push({ axis, ...snap.target })
    return snap?.delta ?? 0
  }
  const moved: Rect = { ...bounds, x: bounds.x + dx, y: bounds.y + dy }
  return {
    dx: roundMm(dx + snapAxis('x', moved.x, moved.width)),
    dy: roundMm(dy + snapAxis('y', moved.y, moved.height)),
    guides,
  }
}

/** Snaps a single point, for resizing. Use only for unrotated elements; others follow the pointer. */
export function snapPoint(
  document: LabelDocument,
  excludedIds: readonly string[],
  point: Point,
  options: SnapOptions,
): Point & { guides: SnapGuide[] } {
  const x = findSnap([point.x], getSnapTargets(document, excludedIds, 'x'), options)
  const y = findSnap([point.y], getSnapTargets(document, excludedIds, 'y'), options)
  const guides: SnapGuide[] = []
  if (x) guides.push({ axis: 'x', ...x.target })
  if (y) guides.push({ axis: 'y', ...y.target })
  return { x: point.x + (x?.delta ?? 0), y: point.y + (y?.delta ?? 0), guides }
}
