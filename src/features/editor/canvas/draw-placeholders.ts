import type { LabelDocument, LabelElement } from '@/lib/label'
import { validateBarcode, validateQr } from '@/lib/label/codes'
import { getIconPaths } from '@/lib/label/icons'
import { getLayerName } from '@/lib/label/names'
import { getLoadedImage } from '@/lib/label/render'

const COLOR = '#dc2626'

/** Nothing of it would be printed, so on the canvas it could not even be found. */
function isInvisible(element: LabelElement): boolean {
  switch (element.type) {
    case 'barcode':
      return validateBarcode(element.symbology, element.value) !== null
    case 'qr':
      return validateQr(element.value, element.errorCorrection) !== null
    case 'icon':
      return getIconPaths(element.icon) === null
    case 'image':
      return getLoadedImage(element.src) === null
    default:
      return false
  }
}

/**
 * Marks where broken elements are. Only for editing: never part of the preview, a print or an export.
 * The context's origin is the top left corner of the label.
 */
export function drawPlaceholders(
  context: CanvasRenderingContext2D,
  document: LabelDocument,
  { scale, ratio }: { scale: number; ratio: number },
): void {
  for (const element of document.elements) {
    if (element.hidden || !isInvisible(element)) continue
    const [width, height] = [element.width * scale, element.height * scale]
    context.save()
    context.translate(
      (element.x + element.width / 2) * scale,
      (element.y + element.height / 2) * scale,
    )
    context.rotate((element.rotation * Math.PI) / 180)
    context.fillStyle = COLOR
    context.strokeStyle = COLOR
    context.globalAlpha = 0.08
    context.fillRect(-width / 2, -height / 2, width, height)
    context.globalAlpha = 1
    context.lineWidth = ratio
    context.setLineDash([4 * ratio, 3 * ratio])
    context.strokeRect(-width / 2, -height / 2, width, height)
    const size = Math.min(12 * ratio, height * 0.6)
    context.font = `500 ${size}px "Geist Variable", sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    // A narrower one is squeezed.
    context.fillText(getLayerName(element), 0, 0, Math.max(1, width - 8 * ratio))
    context.restore()
  }
}
