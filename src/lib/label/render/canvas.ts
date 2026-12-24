import { type Box, getBounds, type Rect, rotateVector } from '../geometry'
import type { ContentContext } from '../content'
import type { ImageElement, LabelDocument } from '../schema'
import { getCanvasSize, type Size } from '../size'
import { MM_PER_INCH } from '../units'
import { canvasMeasurer, getFontCss } from './fonts'
import { getLoadedImage } from './images'
import { toMonochrome } from './monochrome'
import {
  buildScene,
  getBorderItem,
  type Ink,
  placeCodeOnGrid,
  type SceneItem,
  type ShapeItem,
} from './scene'
import { splitGraphemes } from './text-layout'

export type LabelCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export const DEFAULT_DPI = 203

export interface RenderOptions extends ContentContext {
  /** Scale of the output. For a raster of a printer: `pixelsPerMm(dpi)`. */
  pixelsPerMm: number
  /**
   * Resolution of the printer the label is meant for (default 203). Barcode and QR modules are laid
   * out in whole dots of this grid at any output scale, so the screen shows what will be printed.
   */
  dpi?: number
  /** White paper under the content. Default true. */
  background?: boolean
  /** Cuts off everything outside the label's shape (round, rounded corners). Default false. */
  clip?: boolean
  /** Draws pictures in pure black and white as printed, instead of in their original colours. */
  monochromeImages?: boolean
  /** Elements to leave out, e.g. the one whose text is being edited in place. */
  excludedIds?: readonly string[]
  /** Throws if an element cannot be drawn, instead of leaving it out. */
  isStrict?: boolean
}

const COLORS: Record<Ink, string> = { black: '#000', white: '#fff' }

export function createCanvas(
  width: number,
  height: number,
): { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D } {
  const canvas = new OffscreenCanvas(width, height)
  // Software rendering: we read the pixels back, and it does not differ between GPUs.
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas is not available')
  return { canvas, context }
}

/** Traces the outline of the label, e.g. for clipping or for drawing the paper. In pixels. */
export function traceLabelShape(
  context: LabelCanvasContext,
  label: LabelDocument['label'],
  scale: number,
): void {
  const { width, height } = getCanvasSize(label)
  context.beginPath()
  if (label.shape === 'round') {
    const radius = (width * scale) / 2
    context.arc(radius, radius, radius, 0, 2 * Math.PI)
  } else {
    const radius = Math.min(label.cornerRadius, width / 2, height / 2) * scale
    context.roundRect(0, 0, width * scale, height * scale, radius)
  }
}

type RightAngle = 0 | 90 | 180 | 270

function getRightAngle(rotation: number): RightAngle | null {
  return rotation === 0 || rotation === 90 || rotation === 180 || rotation === 270 ? rotation : null
}

interface Painter {
  context: LabelCanvasContext
  scale: number
  dpi: number
  monochromeImages: boolean
  /** Size of the label in pixels. */
  width: number
  height: number
}

/**
 * Draws the printable content of a label with its top left corner at the context's origin. It is
 * synchronous and draws with what is loaded: await `prepareLabel` first, otherwise text appears in a
 * fallback font and pictures are missing.
 *
 * Shapes and codes are aligned to whole pixels. That requires the context's current transformation to
 * be a translation by whole pixels; scale with `pixelsPerMm` (times `devicePixelRatio`) instead.
 */
export function renderLabel(
  document: LabelDocument,
  context: LabelCanvasContext,
  options: RenderOptions,
): void {
  const { pixelsPerMm: scale, dpi = DEFAULT_DPI, background = true, clip = false } = options
  const scene = buildScene(document, {
    measurer: canvasMeasurer,
    dpi,
    now: options.now,
    copyIndex: options.copyIndex,
    excludedIds: options.excludedIds,
    isStrict: options.isStrict,
  })
  const monochromeImages = options.monochromeImages ?? false
  const canvas = getCanvasSize(document.label)
  const width = Math.ceil(canvas.width * scale)
  const height = Math.ceil(canvas.height * scale)
  const painter: Painter = { context, scale, dpi, monochromeImages, width, height }

  context.save()
  if (clip) {
    traceLabelShape(context, document.label, scale)
    context.clip()
  }
  if (background) {
    context.fillStyle = COLORS.white
    context.fillRect(0, 0, width, height)
  }
  const border = getBorderItem(document)
  if (border) drawShape(painter, { x: 0, y: 0, ...canvas, rotation: 0 }, border)
  for (const { element, items } of scene) {
    for (const item of items) drawItem(painter, element, item)
  }
  context.restore()
}

function drawItem(painter: Painter, box: Box, item: SceneItem): void {
  switch (item.kind) {
    case 'rect':
    case 'ellipse':
      return drawShape(painter, box, item)
    case 'text':
      return drawText(painter, box, item)
    case 'icon':
      return drawIcon(painter, box, item)
    case 'code':
      return drawCode(painter, box, item)
    case 'image':
      return drawImage(painter, box, item.image)
  }
}

/** Runs `draw` with the origin at the top left corner of the rotated box, in pixels. */
function inBox({ context, scale }: Painter, box: Box, draw: () => void): void {
  context.save()
  context.translate((box.x + box.width / 2) * scale, (box.y + box.height / 2) * scale)
  // `rotate` is skipped for 0, which keeps text on the same path as without any transformation.
  if (box.rotation !== 0) context.rotate((box.rotation * Math.PI) / 180)
  context.translate((-box.width / 2) * scale, (-box.height / 2) * scale)
  draw()
  context.restore()
}

/** Position in label coordinates (mm) of a point in an element's own coordinates. */
function toLabel(box: Box, x: number, y: number) {
  const offset = rotateVector({ x: x - box.width / 2, y: y - box.height / 2 }, box.rotation)
  return { x: box.x + box.width / 2 + offset.x, y: box.y + box.height / 2 + offset.y }
}

function drawShape(painter: Painter, box: Box, item: ShapeItem): void {
  const { context, scale } = painter
  // Whole pixels: a fractional edge would print one dot wider or narrower at random.
  const stroke = item.stroke ? Math.max(1, Math.round(item.stroke.width * scale)) : 0

  const paint = (x: number, y: number, width: number, height: number) => {
    const trace = (inset: number) => {
      const w = width - 2 * inset
      const h = height - 2 * inset
      if (w <= 0 || h <= 0) return
      if (item.kind === 'ellipse') {
        context.moveTo(x + width - inset, y + height / 2)
        context.ellipse(x + width / 2, y + height / 2, w / 2, h / 2, 0, 0, 2 * Math.PI)
      } else if (item.radius > 0) {
        context.roundRect(x + inset, y + inset, w, h, Math.max(0, item.radius * scale - inset))
      } else {
        context.rect(x + inset, y + inset, w, h)
      }
    }
    if (item.fill) {
      context.beginPath()
      trace(0)
      context.fillStyle = COLORS[item.fill]
      context.fill()
    }
    if (item.stroke) {
      context.beginPath()
      trace(0)
      trace(stroke)
      context.fillStyle = COLORS[item.stroke.color]
      context.fill('evenodd')
    }
  }

  if (getRightAngle(box.rotation) === null) {
    inBox(painter, box, () =>
      paint(item.x * scale, item.y * scale, item.width * scale, item.height * scale),
    )
    return
  }
  const a = toLabel(box, item.x, item.y)
  const b = toLabel(box, item.x + item.width, item.y + item.height)
  const isTurned = box.rotation === 90 || box.rotation === 270
  const [labelWidth, labelHeight] = isTurned ? [item.height, item.width] : [item.width, item.height]
  /** First pixel and number of pixels on one axis. */
  const snap = (from: number, to: number, size: number) => {
    const start = Math.round(Math.min(from, to) * scale)
    // The thickness of a line must not depend on where the line happens to be.
    const isThin = size * scale < 4
    const length = isThin
      ? Math.round(size * scale)
      : Math.round(Math.max(from, to) * scale) - start
    return [start, Math.max(1, length)] as const
  }
  const [left, width] = snap(a.x, b.x, labelWidth)
  const [top, height] = snap(a.y, b.y, labelHeight)
  paint(left, top, width, height)
}

function drawText(painter: Painter, box: Box, item: Extract<SceneItem, { kind: 'text' }>): void {
  const { context, scale } = painter
  inBox(painter, box, () => {
    context.font = getFontCss(item.font, item.weight, item.size * scale)
    context.textRendering = 'geometricPrecision'
    context.textBaseline = 'alphabetic'
    context.textAlign = 'left'
    context.fillStyle = COLORS[item.color]
    // Whole pixels keep the bottom of the letters crisp.
    const y = box.rotation === 0 ? snapBaseline(box.y, item.baseline, scale) : item.baseline * scale
    if (item.letterSpacing === 0) {
      context.fillText(item.text, item.x * scale, y)
      return
    }
    let x = item.x
    for (const character of splitGraphemes(item.text)) {
      context.fillText(character, x * scale, y)
      const advance = canvasMeasurer.width(character, item.font, item.weight)
      x += (advance + item.letterSpacing) * item.size
    }
  })
}

/** Baseline inside a box so that it falls on a whole pixel of the label. */
function snapBaseline(boxY: number, baseline: number, scale: number): number {
  return Math.round((boxY + baseline) * scale) - boxY * scale
}

function drawIcon(painter: Painter, box: Box, item: Extract<SceneItem, { kind: 'icon' }>): void {
  const { context, scale } = painter
  inBox(painter, box, () => {
    context.translate(item.x * scale, item.y * scale)
    context.scale(item.scale * scale, item.scale * scale)
    context.lineWidth = item.strokeWidth
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = COLORS[item.color]
    for (const path of item.paths) context.stroke(new Path2D(path))
  })
}

function drawCode(painter: Painter, box: Box, item: Extract<SceneItem, { kind: 'code' }>): void {
  const { context, scale, dpi } = painter
  // Exactly 1 when rendering for the printer. Avoid 0.9999..., which would blur every edge.
  const ratio = (scale * MM_PER_INCH) / dpi
  const dot = Math.abs(ratio - 1) < 1e-6 ? 1 : ratio
  context.fillStyle = COLORS.black
  const rotation = getRightAngle(box.rotation)
  if (rotation === null) {
    inBox(painter, box, () => {
      const left = item.centerX * scale - (item.columns * dot) / 2
      const top = item.centerY * scale - (item.rows * dot) / 2
      fillRects(context, item.rects, dot, left, top)
    })
    return
  }
  const center = toLabel(box, item.centerX, item.centerY)
  fillRects(context, placeCodeOnGrid(item, center, rotation, dpi), dot, 0, 0)
}

/** One path for all, so that no gaps appear between rectangles that touch on a fraction of a pixel. */
function fillRects(
  context: LabelCanvasContext,
  rects: readonly (readonly [number, number, number, number])[],
  dot: number,
  left: number,
  top: number,
): void {
  context.beginPath()
  for (const [x, y, w, h] of rects) context.rect(left + x * dot, top + y * dot, w * dot, h * dot)
  context.fill()
}

function drawImage(painter: Painter, box: Box, image: ImageElement): void {
  const { context, scale, monochromeImages } = painter
  const bitmap = getLoadedImage(image.src)
  if (!bitmap) return
  if (!monochromeImages) {
    inBox(painter, box, () => {
      drawFitted(context, image.invert ? getInverted(bitmap) : bitmap, image, scale)
    })
    return
  }
  // Convert in the pixels of the output, after scaling and rotating, or dots would be blurred again.
  const bounds = getBounds(box)
  const left = Math.max(0, Math.floor(bounds.x * scale))
  const top = Math.max(0, Math.floor(bounds.y * scale))
  const width = Math.min(painter.width, Math.ceil((bounds.x + bounds.width) * scale)) - left
  const height = Math.min(painter.height, Math.ceil((bounds.y + bounds.height) * scale)) - top
  if (width < 1 || height < 1) return
  const layer = createCanvas(width, height)
  layer.context.translate(-left, -top)
  inBox({ ...painter, context: layer.context }, box, () =>
    drawFitted(layer.context, bitmap, image, scale),
  )
  const pixels = layer.context.getImageData(0, 0, width, height)
  const { mode, threshold, invert } = image
  toMonochrome(pixels, { mode, threshold, invert, keepTransparency: true })
  layer.context.putImageData(pixels, 0, 0)
  context.drawImage(layer.canvas, left, top)
}

/** In place; transparency stays. */
export function invertColors(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i++) if (i % 4 !== 3) data[i] = 255 - (data[i] ?? 0)
}

const inverted = new WeakMap<ImageBitmap, OffscreenCanvas>()

/** Not with `context.filter`: Safari ignores it, and clipping makes it unreliable elsewhere. */
function getInverted(bitmap: ImageBitmap): OffscreenCanvas {
  let result = inverted.get(bitmap)
  if (!result) {
    const { canvas, context } = createCanvas(bitmap.width, bitmap.height)
    context.drawImage(bitmap, 0, 0)
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height)
    invertColors(pixels.data)
    context.putImageData(pixels, 0, 0)
    result = canvas
    inverted.set(bitmap, result)
  }
  return result
}

/** Where a picture is drawn in its box. With `cover` it is larger than the box and has to be cut. */
export function fitPicture(fit: ImageElement['fit'], picture: Size, box: Size): Rect {
  if (fit === 'fill') return { x: 0, y: 0, width: box.width, height: box.height }
  const ratios = [box.width / picture.width, box.height / picture.height] as const
  const ratio = fit === 'contain' ? Math.min(...ratios) : Math.max(...ratios)
  const [width, height] = [picture.width * ratio, picture.height * ratio]
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height }
}

function drawFitted(
  context: LabelCanvasContext,
  bitmap: ImageBitmap | OffscreenCanvas,
  { fit, width, height }: ImageElement,
  scale: number,
): void {
  const w = width * scale
  const h = height * scale
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  if (fit === 'cover') {
    // Not by drawing only a part of the picture: that is resampled differently, so labels would not
    // print as they did before.
    context.beginPath()
    context.rect(0, 0, w, h)
    context.clip()
  }
  const rect = fitPicture(fit, bitmap, { width: w, height: h })
  context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height)
}
