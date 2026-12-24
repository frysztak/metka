/**
 * Scanners need clear space around a code. The space is not reserved inside the element's box: that
 * would shrink the codes of existing labels, and usually there is enough free space anyway.
 */
import type { ContentContext } from '../content'
import { type Box, getBounds, type Rect, rotateVector } from '../geometry'
import type { LabelDocument, Symbology } from '../schema'
import { getCanvasSize, type Size } from '../size'
import { MM_PER_INCH } from '../units'
import { buildScene, getBorderItem, type SceneElement, type SceneItem } from './scene'
import type { TextMeasurer } from './text-layout'

/** Modules on each side, from the standards. For EAN and UPC the smaller side, as they differ. */
const QUIET_MODULES: Record<Symbology, number> = {
  code128: 10,
  code39: 10,
  itf: 10,
  ean13: 7,
  ean8: 7,
  upca: 9,
}
const QR_QUIET_MODULES = 4
/** Rounding to whole dots must not cause a warning. */
const TOLERANCE_MM = 0.15

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** A rectangle given in an element's own coordinates, on the label. */
function toLabelBounds(box: Box, { x, y, width, height }: Rect): Rect {
  const center = rotateVector(
    { x: x + width / 2 - box.width / 2, y: y + height / 2 - box.height / 2 },
    box.rotation,
  )
  return getBounds({
    x: box.x + box.width / 2 + center.x - width / 2,
    y: box.y + box.height / 2 + center.y - height / 2,
    width,
    height,
    rotation: box.rotation,
  })
}

/** Where an item prints black, roughly. White items and the inside of outlines are clear. */
function getInk(item: SceneItem, element: Size, measurer: TextMeasurer): Rect[] {
  switch (item.kind) {
    case 'text': {
      if (item.color === 'white') return []
      const { ascent, descent } = measurer.metrics(item.font, item.weight)
      const characters = item.letterSpacing === 0 ? 0 : item.text.length - 1
      const em = measurer.width(item.text, item.font, item.weight) + characters * item.letterSpacing
      return [
        {
          x: item.x,
          y: item.baseline - ascent * item.size,
          width: em * item.size,
          height: (ascent + descent) * item.size,
        },
      ]
    }
    case 'code': {
      const [width, height] = [item.columns, item.rows]
      return [{ x: item.centerX - width / 2, y: item.centerY - height / 2, width, height }]
    }
    case 'image':
    case 'icon':
      return item.kind === 'icon' && item.color === 'white'
        ? []
        : [{ x: 0, y: 0, width: element.width, height: element.height }]
    case 'rect':
    case 'ellipse': {
      if (item.fill === 'black') return [item]
      if (item.stroke?.color !== 'black') return []
      // Between a round outline and the corners of its box there is nothing to judge simply.
      if (item.kind === 'ellipse') return []
      const { x, y, width, height } = item
      const line = Math.min(item.stroke.width, width, height)
      return [
        { x, y, width, height: line },
        { x, y: y + height - line, width, height: line },
        { x, y, width: line, height },
        { x: x + width - line, y, width: line, height },
      ]
    }
  }
}

/** The code and the space it needs, on the label. `null` for elements other than readable codes. */
function getQuietZone({ element, items }: SceneElement, dpi: number): Rect | null {
  if (element.type !== 'barcode' && element.type !== 'qr') return null
  const code = items.find((item) => item.kind === 'code')
  // Too small or tilted codes have worse problems, which are reported.
  if (!code || code.moduleDots === 0 || element.rotation % 90 !== 0) return null
  const dot = MM_PER_INCH / dpi
  const [width, height] = [code.columns * dot, code.rows * dot]
  const isQr = element.type === 'qr'
  const modules = isQr ? QR_QUIET_MODULES : QUIET_MODULES[element.symbology]
  const space = Math.max(0, modules * code.moduleDots * dot - TOLERANCE_MM)
  // Above and below the bars nothing is needed.
  const spaceY = isQr ? space : 0
  return toLabelBounds(element, {
    x: code.centerX - width / 2 - space,
    y: code.centerY - height / 2 - spaceY,
    width: width + 2 * space,
    height: height + 2 * spaceY,
  })
}

/** Ids of the codes with something black, or the edge of the label, in the space they need. */
export function findCrowdedCodes(
  document: LabelDocument,
  options: ContentContext & { dpi: number; measurer?: TextMeasurer },
): ReadonlySet<string> {
  const { dpi, measurer } = options
  const crowded = new Set<string>()
  const hasCode = document.elements.some(
    ({ type, hidden }) => !hidden && (type === 'barcode' || type === 'qr'),
  )
  if (!measurer || !hasCode) return crowded
  const scene = buildScene(document, { ...options, measurer })
  const canvas = getCanvasSize(document.label)
  const dot = MM_PER_INCH / dpi
  const ink = scene.map(({ element, items }) =>
    items.flatMap((item) =>
      getInk(item, element, measurer).map((rect) => toLabelBounds(element, toMm(item, rect, dot))),
    ),
  )
  const border = getBorderItem(document)
  // Its coordinates are those of the label already.
  const borderInk = border ? getInk(border, canvas, measurer) : []
  scene.forEach((candidate, index) => {
    const zone = getQuietZone(candidate, dpi)
    if (!zone) return
    const isBeyondEdge =
      zone.x < 0 ||
      zone.y < 0 ||
      zone.x + zone.width > canvas.width ||
      zone.y + zone.height > canvas.height
    const isTouched =
      borderInk.some((rect) => intersects(zone, rect)) ||
      ink.some((rects, other) => other !== index && rects.some((rect) => intersects(zone, rect)))
    if (isBeyondEdge || isTouched) crowded.add(candidate.element.id)
  })
  return crowded
}

/** Codes are measured in dots. */
function toMm(item: SceneItem, rect: Rect, dot: number): Rect {
  if (item.kind !== 'code') return rect
  const [width, height] = [rect.width * dot, rect.height * dot]
  return { x: item.centerX - width / 2, y: item.centerY - height / 2, width, height }
}
