/** Printing through the browser's print dialog, for printers the operating system has a driver for. */
import { hasSerial, type LabelDocument } from '@/lib/label'
import { getExportResolution, prepareLabel, renderForPrint } from '@/lib/label/render'
import { getPrintSize } from './rolls'

/**
 * A multiple of most label printers' resolution would be ideal, but the driver scales anyway. Large labels
 * get less, so that they do not use up the memory.
 */
export const SYSTEM_DPI = 600

export interface PrintPage {
  /** URL of the picture. */
  src: string
  widthMm: number
  heightMm: number
}

/** A document with nothing but the labels, one per page. All pages get the size of the first one. */
export function buildPrintDocument(pages: readonly PrintPage[]): string {
  const [first] = pages
  if (!first) throw new Error('Nothing to print')
  const images = pages
    .map(
      ({ src, widthMm, heightMm }) =>
        `<div><img alt="" src="${src}" style="width:${widthMm}mm;height:${heightMm}mm"></div>`,
    )
    .join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Metka</title><style>
@page{size:${first.widthMm}mm ${first.heightMm}mm;margin:0}
html,body{margin:0;padding:0}
div{width:${first.widthMm}mm;height:${first.heightMm}mm;overflow:hidden;break-inside:avoid}
div+div{break-before:page}
img{display:block;image-rendering:pixelated}
</style></head><body>${images}</body></html>`
}

async function toObjectUrl(
  document: LabelDocument,
  dpi: number,
  copyIndex: number,
): Promise<string> {
  // Rotation 0: the page is what a label printer takes in, so tapes run lengthwise.
  const { width, height, data } = await renderForPrint(document, { dpi, copyIndex })
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0)
  return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }))
}

function loadFrame(html: string): Promise<HTMLIFrameElement> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    // Not `display: none`: some browsers do not print such frames.
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    frame.dataset.slot = 'system-print'
    // The load event waits for the pictures.
    frame.addEventListener('load', () => resolve(frame), { once: true })
    frame.srcdoc = html
    document.body.append(frame)
  })
}

/**
 * Opens the browser's print dialog with the label, one page per copy. Resolves when the dialog is
 * closed or, in browsers that do not wait, open. Whether anything was printed cannot be found out.
 * Rejects if `signal` is aborted before that.
 */
export async function printWithSystem(
  source: LabelDocument,
  copies: number,
  signal?: AbortSignal,
): Promise<void> {
  const isSerial = hasSerial(source)
  const pages: PrintPage[] = []
  const revoke = () => {
    for (const { src } of new Set(pages)) URL.revokeObjectURL(src)
  }
  try {
    for (let copy = 0; copy < copies; copy++) {
      signal?.throwIfAborted()
      const first = pages[0]
      if (first && !isSerial) {
        pages.push(first)
        continue
      }
      const ready = await prepareLabel(source, { copyIndex: copy })
      const { acrossMm, alongMm } = getPrintSize(ready.label)
      const dpi = getExportResolution(ready, SYSTEM_DPI)
      pages.push({
        src: await toObjectUrl(source, dpi, copy),
        widthMm: acrossMm,
        heightMm: alongMm,
      })
    }
  } catch (error) {
    revoke()
    throw error
  }
  const frame = await loadFrame(buildPrintDocument(pages))
  const cleanUp = () => {
    frame.remove()
    revoke()
  }
  if (signal?.aborted) {
    cleanUp()
    signal.throwIfAborted()
  }
  const target = frame.contentWindow
  if (!target) {
    cleanUp()
    throw new Error('The print frame is not available')
  }
  target.addEventListener('afterprint', () => setTimeout(cleanUp, 1000), { once: true })
  target.focus()
  target.print()
}
