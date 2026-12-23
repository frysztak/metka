/** Files for the export dialog. "Metka file" (.json) is in `../file.ts`. */
import type { ContentContext } from '../content'
import type { LabelDocument } from '../schema'
import { getCanvasSize } from '../size'
import { mmToPoints } from '../units'
import { DEFAULT_DPI } from './canvas'
import { canvasMeasurer } from './fonts'
import { getRasterSize, prepareLabel, type RasterOptions, renderToCanvas } from './pixels'
import { setPngResolution } from './png'
import { buildScene, type TextItem } from './scene'
import { buildSvg, type SvgOptions } from './svg'

export const exportResolutions = [203, 300, 600] as const
export type ExportResolution = (typeof exportResolutions)[number]

/**
 * Dots of the largest raster, enough for A4 at 600 dpi and for the largest label at 300 dpi. Making
 * it takes some 12 bytes per dot; much more would make small computers kill the page.
 */
const MAX_EXPORT_DOTS = 40_000_000

export function isExportable(document: LabelDocument, dpi: number): boolean {
  const { width, height } = getRasterSize(document, dpi)
  return width * height <= MAX_EXPORT_DOTS
}

/** The wanted resolution, or the highest one below it that is possible for a label of this size. */
export function getExportResolution(
  document: LabelDocument,
  wanted: ExportResolution,
): ExportResolution {
  const possible = exportResolutions.filter((dpi) => dpi <= wanted && isExportable(document, dpi))
  return possible.at(-1) ?? exportResolutions[0]
}

/** PNG of the label, one pixel per dot, with the resolution stored in the file. */
export async function labelToPng(document: LabelDocument, options: RasterOptions): Promise<Blob> {
  if (!isExportable(document, options.dpi)) {
    throw new Error('The label is too large for this resolution')
  }
  const canvas = await renderToCanvas(document, options)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  const png = setPngResolution(new Uint8Array(await blob.arrayBuffer()), options.dpi)
  return new Blob([png], { type: 'image/png' })
}

/** A single page of exactly the size of the label, containing the same raster as the PNG. */
export async function labelToPdf(source: LabelDocument, options: RasterOptions): Promise<Blob> {
  const document = await prepareLabel(source, options)
  const [png, { PDFDocument }] = await Promise.all([
    labelToPng(document, options),
    // Large and rarely needed.
    import('@cantoo/pdf-lib'),
  ])
  const { width, height } = getCanvasSize(document.label)
  const size = { width: mmToPoints(width), height: mmToPoints(height) }
  const pdf = await PDFDocument.create()
  pdf.setCreator('Metka')
  const image = await pdf.embedPng(await png.arrayBuffer())
  pdf.addPage([size.width, size.height]).drawImage(image, { x: 0, y: 0, ...size })
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' })
}

async function getOutliner(texts: readonly TextItem[]) {
  // Large, and only needed here.
  const [{ createOutliner }, { outlineFonts }] = await Promise.all([
    import('./outline'),
    import('./outline-fonts'),
  ])
  return createOutliner(texts, outlineFonts, canvasMeasurer)
}

export async function labelToSvg(
  source: LabelDocument,
  options: ContentContext & Pick<SvgOptions, 'dpi' | 'background'> = {},
): Promise<string> {
  const document = await prepareLabel(source, options)
  const all = { dpi: DEFAULT_DPI, ...options, measurer: canvasMeasurer, isStrict: true }
  const texts = buildScene(document, all)
    .flatMap(({ items }) => items)
    .filter((item) => item.kind === 'text')
  const outline = texts.length === 0 ? undefined : await getOutliner(texts)
  return buildSvg(document, { ...all, outline })
}
