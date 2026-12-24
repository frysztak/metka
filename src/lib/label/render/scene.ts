/**
 * Turns elements into primitive drawing instructions. The canvas and the SVG output draw the same
 * scene, so they cannot disagree about layout. No DOM in here.
 */
import { encodeBarcode, encodeQr } from '../codes'
import { type ContentContext, resolveText } from '../content'
import { ICON_GRID, getIconPaths } from '../icons'
import type {
  BarcodeElement,
  FontId,
  FontWeight,
  ImageElement,
  LabelDocument,
  LabelElement,
  LineElement,
  QrElement,
  TextLikeElement,
} from '../schema'
import { pixelsPerMm, pointsToMm } from '../units'
import { getCanvasSize, type Size } from '../size'
import { layoutText, splitGraphemes, type TextMeasurer, type TextStyle } from './text-layout'

export type Ink = 'black' | 'white'

/** Lengths in mm, relative to the top left corner of the element's unrotated box. */
export type SceneItem =
  | {
      kind: 'rect' | 'ellipse'
      x: number
      y: number
      width: number
      height: number
      radius: number
      fill: Ink | null
      /** Drawn inside the box. */
      stroke: { color: Ink; width: number } | null
    }
  | {
      kind: 'text'
      text: string
      x: number
      baseline: number
      /** mm */
      size: number
      font: FontId
      weight: FontWeight
      /** em */
      letterSpacing: number
      color: Ink
    }
  | {
      kind: 'icon'
      paths: readonly string[]
      x: number
      y: number
      scale: number
      strokeWidth: number
      color: Ink
    }
  | ({ kind: 'code' } & CodeShape)
  | { kind: 'image'; image: ImageElement }

export type ShapeItem = Extract<SceneItem, { kind: 'rect' | 'ellipse' }>
export type TextItem = Extract<SceneItem, { kind: 'text' }>

/** Dark rectangles on a grid of whole printer dots. */
export interface CodeShape {
  /** Centre in mm. */
  centerX: number
  centerY: number
  /** Size of the pattern in dots. */
  columns: number
  rows: number
  /** x, y, width, height in dots. */
  rects: [x: number, y: number, width: number, height: number][]
  /** Dots per module. 0: does not fit the box; the pattern is then drawn larger than the box. */
  moduleDots: number
}

export interface SceneElement {
  element: LabelElement
  items: SceneItem[]
}

export interface SceneOptions extends ContentContext {
  measurer: TextMeasurer
  /** Resolution of the printer; decides the size of barcode and QR modules. */
  dpi: number
  /** Leaves out elements, e.g. the one whose text is being edited in place. */
  excludedIds?: readonly string[]
  /** Throws if an element cannot be drawn, instead of leaving it out. */
  isStrict?: boolean
}

const BARCODE_TEXT_FONT: FontId = 'geist-mono'
/** Human-readable text under barcodes: at most this high, and at most this share of the element. */
const BARCODE_TEXT_MM = 2.6
const BARCODE_TEXT_SHARE = 0.3

/** Whole dots that fit into a length. */
const fitDots = (mm: number, dpi: number) => Math.floor(mm * pixelsPerMm(dpi) + 0.01)

export function layoutBarcode(
  element: BarcodeElement,
  dpi: number,
): { code: CodeShape; text: string; textHeight: number } | null {
  const encoded = encodeBarcode(element.symbology, element.value)
  if (!encoded) return null
  const textHeight = element.showText
    ? Math.min(BARCODE_TEXT_MM, element.height * BARCODE_TEXT_SHARE)
    : 0
  const barHeight = element.height - textHeight
  const moduleDots = Math.floor(fitDots(element.width, dpi) / encoded.modules)
  const scale = Math.max(1, moduleDots)
  const rows = Math.max(1, fitDots(barHeight, dpi))
  return {
    text: encoded.text,
    textHeight,
    code: {
      centerX: element.width / 2,
      centerY: barHeight / 2,
      columns: encoded.modules * scale,
      rows,
      rects: encoded.bars.map(([offset, width]) => [offset * scale, 0, width * scale, rows]),
      moduleDots,
    },
  }
}

export function layoutQr(element: QrElement, dpi: number): CodeShape | null {
  const matrix = encodeQr(element.value, element.errorCorrection)
  if (!matrix) return null
  const size = matrix.length
  const moduleDots = Math.floor(fitDots(Math.min(element.width, element.height), dpi) / size)
  const scale = Math.max(1, moduleDots)
  const rects: CodeShape['rects'] = []
  matrix.forEach((row, y) => {
    // Neighbouring dark modules become one rectangle.
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue
      const start = x
      while (x + 1 < size && row[x + 1]) x++
      rects.push([start * scale, y * scale, (x - start + 1) * scale, scale])
    }
  })
  return {
    centerX: element.width / 2,
    centerY: element.height / 2,
    columns: size * scale,
    rows: size * scale,
    rects,
    moduleDots,
  }
}

function textItems(
  text: string,
  style: TextStyle,
  box: { x: number; y: number; width: number; height: number },
  measurer: TextMeasurer,
  color: Ink,
): SceneItem[] {
  const layout = layoutText(text, style, box, measurer)
  return layout.lines
    .filter((line) => line.text.trim() !== '')
    .map((line) => ({
      kind: 'text',
      text: line.text,
      x: box.x + line.x,
      baseline: box.y + line.baseline,
      size: pointsToMm(layout.fontSize),
      font: style.fontFamily,
      weight: style.fontWeight,
      letterSpacing: style.letterSpacing,
      color,
    }))
}

function fillBox(element: Size, color: Ink): SceneItem {
  const { width, height } = element
  return { kind: 'rect', x: 0, y: 0, width, height, radius: 0, fill: color, stroke: null }
}

/** Black around the letters of inverted text, in em. */
const INVERT_PADDING = 0.1

/**
 * Black under inverted text: the box, and more where letters reach its edge or stick out, such as
 * slanted ones, accents and what follows letter spacing. White on white would be cut off.
 */
function getInvertedBackground(
  element: Size,
  items: readonly SceneItem[],
  measurer: TextMeasurer,
): SceneItem {
  let [left, top, right, bottom] = [0, 0, element.width, element.height]
  for (const item of items) {
    if (item.kind !== 'text') continue
    const { font, weight, size, letterSpacing } = item
    const padding = INVERT_PADDING * size
    let { x } = item
    for (const part of letterSpacing === 0 ? [item.text] : splitGraphemes(item.text)) {
      const width = measurer.width(part, font, weight)
      const ink = measurer.ink?.(part, font, weight) ?? {
        left: 0,
        right: width,
        ...measurer.metrics(font, weight),
      }
      left = Math.min(left, x + ink.left * size - padding)
      right = Math.max(right, x + ink.right * size + padding)
      top = Math.min(top, item.baseline - ink.ascent * size - padding)
      bottom = Math.max(bottom, item.baseline + ink.descent * size + padding)
      x += (width + letterSpacing) * size
    }
  }
  return {
    kind: 'rect',
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    radius: 0,
    fill: 'black',
    stroke: null,
  }
}

function textElementItems(element: TextLikeElement, options: SceneOptions): SceneItem[] {
  const box = { x: 0, y: 0, width: element.width, height: element.height }
  const color = element.invert ? 'white' : 'black'
  const items = textItems(resolveText(element, options), element, box, options.measurer, color)
  if (!element.invert) return items
  return [getInvertedBackground(element, items, options.measurer), ...items]
}

function barcodeItems(element: BarcodeElement, options: SceneOptions): SceneItem[] {
  const layout = layoutBarcode(element, options.dpi)
  if (!layout) return []
  const items: SceneItem[] = [{ kind: 'code', ...layout.code }]
  if (layout.textHeight > 0) {
    const style: TextStyle = {
      fontFamily: BARCODE_TEXT_FONT,
      fontSize: (layout.textHeight / pointsToMm(1)) * 0.95,
      fontWeight: 500,
      align: 'center',
      verticalAlign: 'bottom',
      lineHeight: 1,
      letterSpacing: 0,
      fit: 'shrink',
    }
    const y = element.height - layout.textHeight
    const box = { x: 0, y, width: element.width, height: layout.textHeight }
    // Never wrapped: shrinking only breaks lines at spaces.
    const text = layout.text.replaceAll(' ', '\u00a0')
    items.push(...textItems(text, style, box, options.measurer, 'black'))
  }
  return items
}

function lineItems(element: LineElement): SceneItem[] {
  const thickness = element.height
  const dash = { solid: element.width, dashed: 3 * thickness, dotted: thickness }[element.style]
  const gap = { solid: 0, dashed: 2 * thickness, dotted: thickness }[element.style]
  // As many whole dashes as fit, spread so that the line ends with one.
  const count = gap === 0 ? 1 : Math.max(1, Math.floor((element.width + gap) / (dash + gap)))
  const pitch = count > 1 ? (element.width - dash) / (count - 1) : 0
  return Array.from({ length: count }, (_, index) => ({
    kind: 'rect',
    x: index * pitch,
    y: 0,
    width: Math.min(dash, element.width),
    height: thickness,
    radius: 0,
    fill: 'black',
    stroke: null,
  }))
}

function getItems(element: LabelElement, options: SceneOptions): SceneItem[] {
  switch (element.type) {
    case 'text':
    case 'date':
    case 'serial':
      return textElementItems(element, options)
    case 'barcode':
      return barcodeItems(element, options)
    case 'qr': {
      const code = layoutQr(element, options.dpi)
      return code ? [{ kind: 'code', ...code }] : []
    }
    case 'image':
      return [{ kind: 'image', image: element }]
    case 'shape': {
      const { width, height, strokeWidth, fill, cornerRadius } = element
      return [
        {
          kind: element.shape,
          x: 0,
          y: 0,
          width,
          height,
          radius: element.shape === 'rect' ? Math.min(cornerRadius, width / 2, height / 2) : 0,
          fill: fill === 'none' ? null : fill,
          stroke: strokeWidth > 0 ? { color: 'black', width: strokeWidth } : null,
        },
      ]
    }
    case 'icon': {
      const paths = getIconPaths(element.icon)
      if (!paths) return []
      const size = Math.min(element.width, element.height)
      const icon: SceneItem = {
        kind: 'icon',
        paths,
        x: (element.width - size) / 2,
        y: (element.height - size) / 2,
        scale: size / ICON_GRID,
        strokeWidth: element.strokeWidth,
        color: element.invert ? 'white' : 'black',
      }
      return element.invert ? [fillBox(element, 'black'), icon] : [icon]
    }
    case 'line':
      return lineItems(element)
  }
}

/** One element that cannot be drawn must not take the others, or the editor, with it. */
function getItemsSafely(element: LabelElement, options: SceneOptions): SceneItem[] {
  if (options.isStrict) return getItems(element, options)
  try {
    return getItems(element, options)
  } catch {
    // `getLabelIssues` reports it.
    return []
  }
}

/**
 * The line around the label, relative to the label. It lies below the elements. `null` without a
 * border, or if the offset leaves no room for it.
 */
export function getBorderItem(document: LabelDocument): ShapeItem | null {
  const { border, label } = document
  if (!border) return null
  const { offset, thickness } = border
  const canvas = getCanvasSize(label)
  const width = canvas.width - 2 * offset
  const height = canvas.height - 2 * offset
  if (width <= 0 || height <= 0) return null
  const outerRadius = Math.min(label.cornerRadius, canvas.width / 2, canvas.height / 2)
  return {
    kind: label.shape === 'round' ? 'ellipse' : 'rect',
    x: offset,
    y: offset,
    width,
    height,
    // Parallel to the edge of the label.
    radius: label.shape === 'round' ? 0 : Math.max(0, outerRadius - offset),
    fill: null,
    stroke: { color: 'black', width: thickness },
  }
}

/** Visible elements, bottom to top. The border is separate, see `getBorderItem`. */
export function buildScene(document: LabelDocument, options: SceneOptions): SceneElement[] {
  return document.elements
    .filter((element) => !element.hidden && !options.excludedIds?.includes(element.id))
    .map((element) => ({ element, items: getItemsSafely(element, options) }))
}

/** Moves the dot rectangles of a code to the label raster, for rotations by right angles only. */
export function placeCodeOnGrid(
  code: CodeShape,
  center: { x: number; y: number },
  rotation: 0 | 90 | 180 | 270,
  dpi: number,
): [x: number, y: number, width: number, height: number][] {
  const { columns, rows } = code
  const turned = rotation === 90 || rotation === 270
  const left = Math.round(center.x * pixelsPerMm(dpi) - (turned ? rows : columns) / 2)
  const top = Math.round(center.y * pixelsPerMm(dpi) - (turned ? columns : rows) / 2)
  return code.rects.map(([x, y, w, h]) => {
    switch (rotation) {
      case 0:
        return [left + x, top + y, w, h]
      case 90:
        return [left + rows - y - h, top + x, h, w]
      case 180:
        return [left + columns - x - w, top + rows - y - h, w, h]
      case 270:
        return [left + y, top + columns - x - w, h, w]
    }
  })
}
