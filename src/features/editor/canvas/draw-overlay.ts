/** Everything on the canvas that is not printed: rulers, grid, guides, selection. */
import {
  type Box,
  formatLength,
  formatNumber,
  getBounds,
  getBoxPoint,
  getCanvasSize,
  getUnionBounds,
  handlePositions,
  type LabelElement,
  pickElement,
  type Rect,
  resizeHandles,
  type SnapGuide,
  type UnitSystem,
} from '@/lib/label'
import { traceLabelShape } from '@/lib/label/render'
import { m } from '@/paraglide/messages'
import { getResizeHandles, getRotateHandlePoint } from '../model/gestures'
import { type EditorState, getSelection, getShownDocument } from '../model/store'
import { getGridStep, getRulerScale, toCanvasPoint } from '../model/viewport'

export interface OverlayColors {
  background: string
  border: string
  borderStrong: string
  tick: string
  text: string
  selection: string
  guide: string
  guideText: string
}

export function readColors(element: Element): OverlayColors {
  const style = getComputedStyle(element)
  const read = (name: string) => style.getPropertyValue(name).trim()
  return {
    background: read('--background'),
    border: read('--border'),
    borderStrong: read('--border-strong'),
    tick: read('--ring'),
    text: read('--muted-foreground'),
    selection: read('--selection'),
    guide: read('--guide'),
    guideText: read('--guide-foreground'),
  }
}

export interface OverlayOptions {
  colors: OverlayColors
  units: UnitSystem
  locale: string
  /** Larger, round handles for fingers. */
  isTouch: boolean
  showRulers: boolean
}

/** Height of a ruler and its distance to the label. */
export const RULER_SIZE = 20
const RULER_GAP = 6
const MONO_FONT = '"Geist Mono Variable", ui-monospace, monospace'

type Context = CanvasRenderingContext2D

/** `context` is scaled to CSS pixels. */
export function drawOverlay(context: Context, state: EditorState, options: OverlayOptions): void {
  const document = getShownDocument(state)
  const selection = getSelection(state)
  const selected = document.elements.filter((element) => selection.includes(element.id))

  if (!state.preview) {
    if (state.showGrid) drawGrid(context, state, options.colors)
    drawSafeArea(context, state, options.colors)
  }
  if (options.showRulers) drawRulers(context, state, selected, options)
  if (state.live) drawGuides(context, state, state.live.guides, options)

  const { hoveredId } = state
  if (hoveredId !== null && !state.live && !selection.includes(hoveredId)) {
    const picked = pickElement(document, selection, hoveredId)
    context.strokeStyle = options.colors.selection
    context.lineWidth = 1
    for (const element of document.elements) {
      if (!picked.includes(element.id)) continue
      traceBox(context, state, element)
      context.stroke()
    }
  }
  if (state.editingId === null) drawSelection(context, state, selected, options)
  if (state.marquee) drawMarquee(context, state, state.marquee, options.colors)
}

/** Half pixels make lines of one pixel sharp. */
const crisp = (value: number) => Math.round(value) + 0.5

function drawGrid(context: Context, state: EditorState, colors: OverlayColors): void {
  const { view } = state
  const { label } = getShownDocument(state)
  const { width, height } = getCanvasSize(label)
  const step = getGridStep(view.scale)
  context.save()
  context.translate(view.x, view.y)
  traceLabelShape(context, label, view.scale)
  context.clip()
  context.fillStyle = colors.tick
  context.globalAlpha = 0.45
  const firstRow = Math.max(1, Math.ceil(-view.y / view.scale / step))
  const lastRow = Math.min(height, (state.canvasSize.height - view.y) / view.scale) / step
  const firstColumn = Math.max(1, Math.ceil(-view.x / view.scale / step))
  const lastColumn = Math.min(width, (state.canvasSize.width - view.x) / view.scale) / step
  context.beginPath()
  for (let row = firstRow; row < lastRow; row++) {
    for (let column = firstColumn; column < lastColumn; column++) {
      context.rect(column * step * view.scale - 0.5, row * step * view.scale - 0.5, 1, 1)
    }
  }
  context.fill()
  context.restore()
}

function drawSafeArea(context: Context, state: EditorState, colors: OverlayColors): void {
  const { view } = state
  const { label } = getShownDocument(state)
  const { width, height } = getCanvasSize(label)
  const margin = label.safeMargin
  if (margin === 0 || margin * 2 >= Math.min(width, height)) return
  const [innerWidth, innerHeight] = [
    (width - 2 * margin) * view.scale,
    (height - 2 * margin) * view.scale,
  ]
  context.save()
  context.translate(crisp(view.x + margin * view.scale), crisp(view.y + margin * view.scale))
  context.beginPath()
  if (label.shape === 'round') {
    context.arc(innerWidth / 2, innerWidth / 2, innerWidth / 2, 0, 2 * Math.PI)
  } else {
    const radius = Math.max(0, label.cornerRadius - margin) * view.scale
    context.roundRect(0, 0, innerWidth, innerHeight, radius)
  }
  context.setLineDash([3, 3])
  context.strokeStyle = colors.tick
  context.globalAlpha = 0.5
  context.stroke()
  context.restore()
}

const range = (start: number, size: number) => [start, start + size] as const

function drawRulers(
  context: Context,
  state: EditorState,
  selected: readonly LabelElement[],
  options: OverlayOptions,
): void {
  const { width, height } = getCanvasSize(getShownDocument(state).label)
  const bounds = getUnionBounds(selected)
  // They stay in sight when the label is larger than the canvas.
  const top = Math.max(0, state.view.y - RULER_GAP - RULER_SIZE)
  const left = Math.max(0, state.view.x - RULER_GAP - RULER_SIZE)
  drawRuler(context, state, options, {
    axis: 'x',
    offset: top,
    length: width,
    marked: bounds && range(bounds.x, bounds.width),
  })
  drawRuler(context, state, options, {
    axis: 'y',
    offset: left,
    length: height,
    marked: bounds && range(bounds.y, bounds.height),
  })
}

function drawRuler(
  context: Context,
  { view, canvasSize }: EditorState,
  { colors, units, locale }: OverlayOptions,
  ruler: {
    axis: 'x' | 'y'
    offset: number
    length: number
    marked: readonly [from: number, to: number] | null
  },
): void {
  const { axis, offset, length } = ruler
  const isHorizontal = axis === 'x'
  const origin = isHorizontal ? view.x : view.y
  const visible = isHorizontal ? canvasSize.width : canvasSize.height
  const isPinned = offset === 0
  /** A rectangle given along and across the ruler. */
  const fill = (along: number, across: number, size: number, thickness: number) => {
    if (isHorizontal) context.fillRect(along, offset + across, size, thickness)
    else context.fillRect(offset + across, along, thickness, size)
  }
  const start = Math.max(0, origin)
  const end = Math.min(visible, origin + length * view.scale)
  if (end <= start) return

  if (isPinned) {
    context.fillStyle = colors.background
    context.globalAlpha = 0.9
    fill(start, 0, end - start, RULER_SIZE)
    context.globalAlpha = 1
  }
  context.fillStyle = colors.tick
  fill(Math.round(start), RULER_SIZE - 1, Math.round(end - start), 1)

  const { tick, labelEvery, unitsPerTick } = getRulerScale(view.scale, units)
  const count = Math.floor(length / tick + 1e-6)
  const lastLabel = Math.floor(count / labelEvery) * labelEvery
  context.font = `10px ${MONO_FONT}`
  context.textBaseline = 'top'
  for (let index = 0; index <= count; index++) {
    const position = Math.round(origin + index * tick * view.scale)
    if (position < start - 40 || position > end + 1) continue
    const isLabelled = index % labelEvery === 0
    context.fillStyle = colors.tick
    fill(position, isLabelled ? RULER_SIZE - 7 : RULER_SIZE - 5, 1, isLabelled ? 6 : 4)
    if (!isLabelled) continue
    const isLast = index === lastLabel && isHorizontal
    const value = formatNumber(index * unitsPerTick, locale) + (isLast ? ` ${units}` : '')
    context.fillStyle = colors.text
    if (isHorizontal) {
      // The last number would stick out over the end of the label.
      const overflow =
        position + 3 + context.measureText(value).width - (origin + length * view.scale)
      const isBeyond = index > 0 && overflow > 0
      context.textAlign = isBeyond ? 'right' : 'left'
      context.fillText(
        value,
        isBeyond ? position - 2 : position + (index === 0 ? 0 : 3),
        offset + 1,
      )
    } else {
      context.textAlign = 'right'
      const isBeyond = position + 12 > origin + length * view.scale && index > 0
      context.fillText(value, offset + RULER_SIZE - 7, isBeyond ? position - 11 : position + 2)
    }
  }

  if (ruler.marked) {
    const [from, to] = ruler.marked
    const markStart = Math.max(start, origin + from * view.scale)
    const markEnd = Math.min(end, origin + to * view.scale)
    context.fillStyle = colors.selection
    if (markEnd > markStart) fill(markStart, RULER_SIZE - 3, markEnd - markStart, 3)
  }
}

function getGuideText(guide: SnapGuide, distance: number, options: OverlayOptions): string {
  switch (guide.source) {
    case 'margin':
      return m.editor_snap_margin({ size: formatLength(distance, options.units, options.locale) })
    case 'center':
      return m.editor_snap_center()
    case 'edge':
      return m.editor_snap_edge()
    case 'element':
      return m.editor_snap_element()
    case 'grid':
      return ''
  }
}

function drawGuides(
  context: Context,
  state: EditorState,
  guides: readonly SnapGuide[],
  options: OverlayOptions,
): void {
  const { view } = state
  const { label } = getShownDocument(state)
  const { width, height } = getCanvasSize(label)
  const [right, bottom] = [view.x + width * view.scale, view.y + height * view.scale]
  context.save()
  context.font = `11px ${MONO_FONT}`
  context.textBaseline = 'alphabetic'
  for (const guide of guides) {
    // The dots of the grid are visible already.
    if (guide.source === 'grid') continue
    const text = getGuideText(guide, label.safeMargin, options)
    const isVertical = guide.axis === 'x'
    const position = crisp((isVertical ? view.x : view.y) + guide.position * view.scale)
    context.beginPath()
    if (isVertical) {
      context.moveTo(position, view.y - 6)
      context.lineTo(position, bottom + 6)
    } else {
      context.moveTo(view.x - 6, position)
      context.lineTo(right + 6, position)
    }
    context.setLineDash([3, 3])
    context.lineWidth = 1
    context.strokeStyle = options.colors.guide
    context.stroke()

    const textWidth = context.measureText(text).width
    let x = position + 4
    let y = bottom + 20
    if (!isVertical) {
      const isRoomRight = right + 10 + textWidth < state.canvasSize.width
      x = isRoomRight ? right + 10 : right - textWidth - 4
      y = isRoomRight ? position + 4 : position - 5
    }
    context.fillStyle = options.colors.guideText
    context.textAlign = 'left'
    context.fillText(text, Math.min(x, state.canvasSize.width - textWidth - 4), y)
  }
  context.restore()
}

/** Outline of a rotated box, a little larger than the box. */
function traceBox(context: Context, { view }: EditorState, box: Box, padding = 0): void {
  const grow = padding / view.scale
  const outer = {
    ...box,
    x: box.x - grow,
    y: box.y - grow,
    width: box.width + 2 * grow,
    height: box.height + 2 * grow,
  }
  context.beginPath()
  for (const [fx, fy] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const) {
    const point = toCanvasPoint(view, getBoxPoint(outer, fx, fy))
    context.lineTo(point.x, point.y)
  }
  context.closePath()
}

function drawSelection(
  context: Context,
  state: EditorState,
  selected: readonly LabelElement[],
  options: OverlayOptions,
): void {
  const { colors } = options
  context.strokeStyle = colors.selection
  for (const element of selected) {
    traceBox(context, state, element)
    context.lineWidth = selected.length > 1 ? 1 : 1.5
    context.setLineDash(element.hidden || element.locked ? [4, 3] : [])
    context.stroke()
  }
  context.setLineDash([])
  const [first] = selected
  if (selected.length > 1) {
    const bounds = getUnionBounds(selected)
    if (!bounds) return
    traceBox(context, state, { ...bounds, rotation: 0 }, 4)
    context.lineWidth = 1.5
    context.stroke()
    return
  }
  // While dragging, the handles would only cover the result.
  if (!first || first.locked || first.hidden || state.live?.kind === 'move') return
  drawHandles(context, state, first, options)
}

function drawHandles(
  context: Context,
  state: EditorState,
  element: LabelElement,
  { colors, isTouch }: OverlayOptions,
): void {
  const { view } = state
  const size = isTouch ? 11 : 8
  const available = getResizeHandles(element)
  context.fillStyle = colors.background
  context.lineWidth = 1.5

  const top = toCanvasPoint(view, getBoxPoint(element, 0.5, 0))
  const rotate = toCanvasPoint(view, getRotateHandlePoint(element, view.scale))
  context.beginPath()
  context.moveTo(top.x, top.y)
  context.lineTo(rotate.x, rotate.y)
  context.stroke()
  context.beginPath()
  context.arc(rotate.x, rotate.y, size / 2 + 0.5, 0, 2 * Math.PI)
  context.fill()
  context.stroke()

  for (const handle of resizeHandles) {
    if (!available.includes(handle)) continue
    const isEdge = handle.length === 1 && element.type !== 'line'
    const isAcross = handle === 'n' || handle === 's'
    const side = (isAcross ? element.width : element.height) * view.scale
    // With a mouse the pointer shows that edges can be dragged, so only corners are marked.
    if (isEdge && (!isTouch || side < 44)) continue
    const point = toCanvasPoint(view, getBoxPoint(element, ...handlePositions[handle]))
    context.save()
    context.translate(point.x, point.y)
    context.rotate((element.rotation * Math.PI) / 180)
    context.beginPath()
    if (isEdge) {
      const [w, h] = isAcross ? [16, 6] : [6, 16]
      context.roundRect(-w / 2, -h / 2, w, h, 3)
    } else if (isTouch) {
      context.arc(0, 0, size / 2, 0, 2 * Math.PI)
    } else {
      context.rect(-size / 2, -size / 2, size, size)
    }
    context.fill()
    context.stroke()
    context.restore()
  }

  if (state.live?.kind === 'rotate') {
    const { x, y, width } = getBounds(element)
    const corner = toCanvasPoint(view, { x: x + width, y })
    context.font = `11px ${MONO_FONT}`
    context.fillStyle = colors.selection
    context.textAlign = 'left'
    context.textBaseline = 'bottom'
    context.fillText(`${element.rotation}°`, corner.x + 8, corner.y - 4)
  }
}

function drawMarquee(
  context: Context,
  { view }: EditorState,
  marquee: Rect,
  colors: OverlayColors,
): void {
  const { x, y } = toCanvasPoint(view, marquee)
  const [width, height] = [marquee.width * view.scale, marquee.height * view.scale]
  context.fillStyle = colors.selection
  context.globalAlpha = 0.08
  context.fillRect(x, y, width, height)
  context.globalAlpha = 1
  context.strokeStyle = colors.selection
  context.lineWidth = 1
  context.strokeRect(crisp(x), crisp(y), Math.round(width), Math.round(height))
}
