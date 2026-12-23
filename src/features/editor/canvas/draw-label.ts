import { getCanvasSize, type LabelDocument, pixelsPerMm } from '@/lib/label'
import {
  createCanvas,
  getRasterSize,
  renderLabel,
  toMonochrome,
  traceLabelShape,
} from '@/lib/label/render'
import { drawPlaceholders } from './draw-placeholders'
import type { View } from '../model/viewport'

/** Colour of the paper in the print preview, so that it is not mistaken for the design. */
const PREVIEW_PAPER = [0xf4, 0xf4, 0xf0] as const

interface DrawOptions {
  view: View
  /** Device pixels per CSS pixel. */
  ratio: number
  dpi: number
  /** Draw the dots of the printer. */
  preview: boolean
}

let raster: {
  document: LabelDocument
  dpi: number
  version: number
  canvas: OffscreenCanvas
} | null = null

/** Exactly the dots that are printed, black on paper. Kept, since scrolling and zooming do not change them. */
function getRaster(document: LabelDocument, dpi: number, version: number): OffscreenCanvas {
  if (raster?.document === document && raster.dpi === dpi && raster.version === version) {
    return raster.canvas
  }
  const { width, height } = getRasterSize(document, dpi)
  const { canvas, context } = createCanvas(width, height)
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  renderLabel(document, context, { pixelsPerMm: pixelsPerMm(dpi), dpi, monochromeImages: true })
  const pixels = context.getImageData(0, 0, width, height)
  toMonochrome(pixels)
  // The paper gets its colour here. Blending the dots over it (`multiply`) while clipped to a rounded
  // shape draws nothing at all on some graphics cards.
  const { data } = pixels
  for (let i = 0; i < data.length; i += 4) if (data[i] !== 0) data.set(PREVIEW_PAPER, i)
  context.putImageData(pixels, 0, 0)
  raster = { document, dpi, version, canvas }
  return canvas
}

/** Draws the label at its place on the canvas, cut to its shape. */
export function drawLabel(
  context: CanvasRenderingContext2D,
  document: LabelDocument,
  options: DrawOptions & { resourceVersion: number },
): void {
  const { view, ratio, dpi, preview } = options
  const scale = view.scale * ratio
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, context.canvas.width, context.canvas.height)
  // Whole pixels, as `renderLabel` requires.
  context.translate(Math.round(view.x * ratio), Math.round(view.y * ratio))
  if (!preview) {
    renderLabel(document, context, { pixelsPerMm: scale, dpi, clip: true })
    drawPlaceholders(context, document, { scale, ratio })
    return
  }
  const image = getRaster(document, dpi, options.resourceVersion)
  const { width, height } = getCanvasSize(document.label)
  context.save()
  traceLabelShape(context, document.label, scale)
  context.clip()
  // Enlarged dots stay sharp squares; reduced ones have to be averaged.
  context.imageSmoothingEnabled = scale < pixelsPerMm(dpi)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width * scale, height * scale)
  context.restore()
}
