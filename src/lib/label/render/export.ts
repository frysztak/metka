/** Files for the export dialog. "Metka file" (.json) is in `../file.ts`. */
import type { ContentContext } from '../content'
import type { LabelDocument } from '../schema'
import { getCanvasSize } from '../size'
import { mmToPoints } from '../units'
import { canvasMeasurer } from './fonts'
import { prepareLabel, type RasterOptions, renderToCanvas } from './pixels'
import { setPngResolution } from './png'
import { buildSvg, type SvgOptions } from './svg'

export const exportResolutions = [203, 300, 600] as const

/** PNG of the label, one pixel per dot, with the resolution stored in the file. */
export async function labelToPng(document: LabelDocument, options: RasterOptions): Promise<Blob> {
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

export async function labelToSvg(
  source: LabelDocument,
  options: ContentContext & Pick<SvgOptions, 'dpi' | 'background'> = {},
): Promise<string> {
  const document = await prepareLabel(source, options)
  return buildSvg(document, { ...options, measurer: canvasMeasurer })
}
