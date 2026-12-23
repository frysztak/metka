/** Rasters for printing, previews and PNG files. */
import type { ContentContext } from '../content'
import type { LabelDocument } from '../schema'
import { getCanvasSize, getPrintRotation } from '../size'
import { mmToDots, pixelsPerMm } from '../units'
import { createCanvas, renderLabel } from './canvas'
import { canvasMeasurer, ensureFontsLoaded } from './fonts'
import { areImagesLoaded, ensureImagesLoaded, retainImages } from './images'
import { type Pixels, rotatePixels, toMonochrome } from './monochrome'
import { reflow } from './reflow'

export interface RasterOptions extends ContentContext {
  dpi: number
  /** Pure black and white, exactly as printed. Default true. */
  monochrome?: boolean
  /** Cuts off everything outside the label's shape. Default false: the printer needs no clipping. */
  clip?: boolean
}

/** `reflow` with the browser's font metrics, after every edit of text. Fonts must be loaded. */
export function reflowDocument(document: LabelDocument, context?: ContentContext): LabelDocument {
  return reflow(document, canvasMeasurer, context)
}

/**
 * Loads the fonts and pictures of a document; await it before `renderLabel` and before measuring.
 * Resolves to the document to draw: boxes and tape length that follow the text are up to date, also
 * for today's date and the given copy. It is the same object if nothing had to change.
 */
export async function prepareLabel(
  document: LabelDocument,
  context: ContentContext = {},
): Promise<LabelDocument> {
  const [fonts] = await Promise.allSettled([
    ensureFontsLoaded(document, context),
    ensureImagesLoaded(document),
  ])
  // Only now, so that whoever goes on with a fallback font has at least the pictures.
  if (fonts.status === 'rejected') throw fonts.reason
  return reflowDocument(document, context)
}

/** Size of the raster in dots. For tapes with automatic length pass a prepared document. */
export function getRasterSize(
  document: LabelDocument,
  dpi: number,
): { width: number; height: number } {
  const { width, height } = getCanvasSize(document.label)
  return { width: mmToDots(width, dpi), height: mmToDots(height, dpi) }
}

/** @throws if the label cannot be drawn completely: never print or export half a label. */
export async function renderToCanvas(
  source: LabelDocument,
  options: RasterOptions,
): Promise<OffscreenCanvas> {
  const release = retainImages(source)
  try {
    return await render(source, options)
  } finally {
    release()
  }
}

async function render(source: LabelDocument, options: RasterOptions): Promise<OffscreenCanvas> {
  const { dpi, monochrome = true, clip, now, copyIndex } = options
  const document = await prepareLabel(source, { now, copyIndex })
  if (!areImagesLoaded(document)) throw new Error('A picture of the label is not loaded')
  const { width, height } = getRasterSize(document, dpi)
  const { canvas, context } = createCanvas(width, height)
  // The label may be a fraction of a dot smaller than the raster.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  renderLabel(document, context, {
    pixelsPerMm: pixelsPerMm(dpi),
    dpi,
    monochromeImages: monochrome,
    clip,
    now,
    copyIndex,
    isStrict: true,
  })
  if (monochrome) {
    const pixels = context.getImageData(0, 0, width, height)
    toMonochrome(pixels)
    context.putImageData(pixels, 0, 0)
  }
  return canvas
}

/**
 * Opaque RGBA pixels, one per printer dot, upright as on the screen. By default already pure black
 * and white, so the printing library's own threshold leaves it unchanged.
 */
export async function renderToPixels(
  document: LabelDocument,
  options: RasterOptions,
): Promise<Pixels> {
  const canvas = await renderToCanvas(document, options)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas is not available')
  const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height)
  return { width, height, data: new Uint8ClampedArray(data) }
}

/**
 * One copy for the printer: like `renderToPixels`, but turned the way the label sits on the roll
 * (portrait design on landscape media, tapes lengthwise). Pass the driver's `capabilities.rotation`.
 */
export async function renderForPrint(
  document: LabelDocument,
  options: ContentContext & { dpi: number; driverRotation?: number },
): Promise<Pixels> {
  const pixels = await renderToPixels(document, options)
  return rotatePixels(pixels, getPrintRotation(document.label, options.driverRotation))
}
