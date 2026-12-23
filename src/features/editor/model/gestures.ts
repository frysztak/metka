/** What dragging on the canvas does to the document. Pure: always computed from the start state. */
import {
  type Box,
  getBoxPoint,
  getCanvasSize,
  getCenter,
  getElement,
  handlePositions,
  isSameElement,
  isTextLike,
  type LabelDocument,
  type LabelElement,
  moveElements,
  type Point,
  resizeElement,
  type ResizeHandle,
  rotateElements,
  rotateVector,
  rotationToPoint,
  scaleTextElement,
  type SnapGuide,
  snapMove,
  type SnapOptions,
  snapPoint,
} from '@/lib/label'

/** `start`: where the pointer was pressed, in mm. */
export type Gesture =
  | { kind: 'move'; base: LabelDocument; ids: readonly string[]; start: Point }
  | { kind: 'resize'; base: LabelDocument; id: string; handle: ResizeHandle; start: Point }
  | { kind: 'rotate'; base: LabelDocument; id: string; start: Point }

export interface Modifiers {
  /** Move: along one axis. Resize: keep proportions. Rotate: steps of 15°. */
  shift: boolean
  /** Ctrl or ⌘: no snapping. */
  free: boolean
}

export interface GestureResult {
  document: LabelDocument
  guides: SnapGuide[]
}

const ROTATION_STEP = 15
/** Without Shift, angles this close to a multiple of 45° snap to it. */
const ROTATION_TOLERANCE = 3

const isCorner = (handle: ResizeHandle) => handle.length === 2

/** Codes and icons are drawn as squares, so another shape would only add empty space. */
const isAlwaysProportional = (element: LabelElement) =>
  element.type === 'qr' || element.type === 'icon'

/** Handles offered for an element; the thickness of a line is set in the panel. */
export function getResizeHandles(element: LabelElement): readonly ResizeHandle[] {
  if (element.type === 'line') return ['w', 'e']
  if (isAlwaysProportional(element)) return ['nw', 'ne', 'se', 'sw']
  if (isTextLike(element) && element.fit === 'hug') return ['nw', 'ne', 'se', 'sw', 'e', 'w']
  return ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w']
}

export function snapAngle(degrees: number, modifiers: Modifiers): number {
  if (modifiers.shift) return (Math.round(degrees / ROTATION_STEP) * ROTATION_STEP) % 360
  const nearest = Math.round(degrees / 45) * 45
  const isClose = !modifiers.free && Math.abs(degrees - nearest) <= ROTATION_TOLERANCE
  return isClose ? nearest % 360 : degrees
}

function move(
  gesture: Extract<Gesture, { kind: 'move' }>,
  point: Point,
  modifiers: Modifiers,
  snap: SnapOptions,
): GestureResult {
  const { base, start } = gesture
  const ids = gesture.ids.filter((id) => getElement(base, id)?.locked === false)
  let dx = point.x - start.x
  let dy = point.y - start.y
  const isHorizontal = Math.abs(dx) >= Math.abs(dy)
  if (modifiers.shift) [dx, dy] = isHorizontal ? [dx, 0] : [0, dy]
  if (modifiers.free) return { document: moveElements(base, ids, dx, dy), guides: [] }
  const snapped = snapMove(base, ids, dx, dy, snap)
  let { guides } = snapped
  if (modifiers.shift) {
    // The other axis does not move, so it must not be pulled to a line either.
    if (isHorizontal) snapped.dy = 0
    else snapped.dx = 0
    guides = guides.filter((guide) => guide.axis === (isHorizontal ? 'x' : 'y'))
  }
  return { document: moveElements(base, ids, snapped.dx, snapped.dy), guides }
}

function resize(
  gesture: Extract<Gesture, { kind: 'resize' }>,
  point: Point,
  modifiers: Modifiers,
  snap: SnapOptions,
): GestureResult {
  const { base, id, handle, start } = gesture
  const element = getElement(base, id)
  if (!element || element.locked) return { document: base, guides: [] }
  // The handle keeps its distance to the pointer, otherwise the element jumps at the first move.
  const position = getBoxPoint(element, ...handlePositions[handle])
  const target = {
    x: position.x + point.x - start.x,
    y: position.y + point.y - start.y,
  }
  if (isTextLike(element) && isCorner(handle)) {
    return { document: scaleTextElement(base, id, handle, target), guides: [] }
  }
  const keepAspect = isCorner(handle) && (modifiers.shift || isAlwaysProportional(element))
  // Snapping a corner moves it off the diagonal, so it only works without fixed proportions.
  if (modifiers.free || keepAspect || element.rotation !== 0) {
    return { document: resizeElement(base, id, handle, target, { keepAspect }), guides: [] }
  }
  const [fx, fy] = handlePositions[handle]
  const snapped = snapPoint(base, [id], target, snap)
  const corrected = {
    x: fx === 0.5 ? target.x : snapped.x,
    y: fy === 0.5 ? target.y : snapped.y,
  }
  return {
    document: resizeElement(base, id, handle, corrected),
    guides: snapped.guides.filter((guide) => (guide.axis === 'x' ? fx !== 0.5 : fy !== 0.5)),
  }
}

/**
 * The same gesture on a document that was changed in the meantime, e.g. by a picture that has been
 * decoded. `null` if what is being dragged, or the label, is not the same any more.
 */
export function rebaseGesture(gesture: Gesture, base: LabelDocument): Gesture | null {
  const ids = gesture.kind === 'move' ? gesture.ids : [gesture.id]
  const isUntouched = ids.every((id) => {
    const [before, after] = [getElement(gesture.base, id), getElement(base, id)]
    return before !== undefined && after !== undefined && isSameElement(before, after)
  })
  const [from, to] = [getCanvasSize(gesture.base.label), getCanvasSize(base.label)]
  const isSameSize = from.width === to.width && from.height === to.height
  return isUntouched && isSameSize ? { ...gesture, base } : null
}

/** The document while the pointer is at `point`. */
export function applyGesture(
  gesture: Gesture,
  point: Point,
  modifiers: Modifiers,
  snap: SnapOptions,
): GestureResult {
  switch (gesture.kind) {
    case 'move':
      return move(gesture, point, modifiers, snap)
    case 'resize':
      return resize(gesture, point, modifiers, snap)
    case 'rotate': {
      const element = getElement(gesture.base, gesture.id)
      if (!element) return { document: gesture.base, guides: [] }
      const turned = rotationToPoint(element, point) - rotationToPoint(element, gesture.start)
      const degrees = (element.rotation + turned + 720) % 360
      return {
        document: rotateElements(gesture.base, gesture.id, snapAngle(degrees, modifiers)),
        guides: [],
      }
    }
  }
}

/** Distance in pixels from the edge of an element to its rotate handle. */
export const ROTATE_HANDLE_OFFSET = 24

/** Position of the rotate handle in mm. */
export function getRotateHandlePoint(box: Box, scale: number): Point {
  const center = getCenter(box)
  const offset = rotateVector(
    { x: 0, y: -(box.height / 2 + ROTATE_HANDLE_OFFSET / scale) },
    box.rotation,
  )
  return { x: center.x + offset.x, y: center.y + offset.y }
}

export type Handle = ResizeHandle | 'rotate'

/** The handle at a point, if any. `radius` is the size of a handle's target in pixels. */
export function getHandleAt(
  element: LabelElement,
  point: Point,
  scale: number,
  radius: number,
): Handle | null {
  const distanceTo = (target: Point) => Math.hypot(point.x - target.x, point.y - target.y) * scale
  if (distanceTo(getRotateHandlePoint(element, scale)) <= radius) return 'rotate'

  const center = getCenter(element)
  const local = rotateVector({ x: point.x - center.x, y: point.y - center.y }, -element.rotation)
  const [halfWidth, halfHeight] = [element.width / 2, element.height / 2]
  const isInside = Math.abs(local.x) < halfWidth && Math.abs(local.y) < halfHeight
  // Inside a small element the handles must leave enough room to grab the element itself.
  const reach = (side: number) => (isInside ? Math.min(radius, (side * scale) / 4) : radius)
  const [reachX, reachY] = [reach(element.width), reach(element.height)]

  const handles = getResizeHandles(element)
  let best: { handle: ResizeHandle; distance: number } | null = null
  for (const handle of handles) {
    if (!isCorner(handle) && element.type !== 'line') continue
    const [fx, fy] = handlePositions[handle]
    const dx = Math.abs(local.x - (fx - 0.5) * element.width) * scale
    const dy = Math.abs(local.y - (fy - 0.5) * element.height) * scale
    if (dx > reachX || dy > (element.type === 'line' ? radius : reachY)) continue
    const distance = Math.hypot(dx, dy)
    if (!best || distance < best.distance) best = { handle, distance }
  }
  if (best || element.type === 'line') return best?.handle ?? null

  // Anywhere on an edge.
  const edgeRadius = Math.min(radius, 10)
  const nearX = Math.abs(local.y) <= halfHeight
  const nearY = Math.abs(local.x) <= halfWidth
  const edges: [ResizeHandle, boolean, number, number][] = [
    ['e', nearX, Math.abs(local.x - halfWidth), element.width],
    ['w', nearX, Math.abs(local.x + halfWidth), element.width],
    ['n', nearY, Math.abs(local.y + halfHeight), element.height],
    ['s', nearY, Math.abs(local.y - halfHeight), element.height],
  ]
  const edge = edges.find(([handle, isNear, distance, side]) => {
    const limit = isInside ? Math.min(edgeRadius, (side * scale) / 6) : edgeRadius
    return handles.includes(handle) && isNear && distance * scale <= limit
  })
  return edge?.[0] ?? null
}

const HANDLE_ANGLES: Record<ResizeHandle, number> = {
  n: 0,
  ne: 45,
  e: 90,
  se: 135,
  s: 180,
  sw: 225,
  w: 270,
  nw: 315,
}
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'] as const

/** Mouse pointer for a handle of a (rotated) element. */
export function getHandleCursor(handle: Handle, rotation: number): string {
  if (handle === 'rotate') return 'grab'
  return CURSORS[Math.round((HANDLE_ANGLES[handle] + rotation) / 45) % 4] ?? 'default'
}
