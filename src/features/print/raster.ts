/** Turns labels into what a printer needs. Browser only. */
import type { LabelDocument } from '@/lib/label'
import { renderForPrint } from '@/lib/label/render'
import {
  type Bitmap1,
  createTestPattern,
  mmToDots,
  type PrinterDriver,
  rasterize,
  rotateBitmap,
} from '@/lib/printing'
import type { Roll } from './rolls'

export async function renderCopy(
  document: LabelDocument,
  { capabilities }: PrinterDriver,
  copyIndex: number,
): Promise<Bitmap1> {
  const { dpi, rotation } = capabilities
  return rasterize(await renderForPrint(document, { dpi, driverRotation: rotation, copyIndex }))
}

/** Height of the ruler pattern including some room below it. */
const TEST_PATTERN_MM = 16

/** A ruler over the whole print head, as long as one label. */
export function renderTestLabel({ capabilities }: PrinterDriver, roll: Roll | null): Bitmap1 {
  const { dpi, headWidthDots, rotation } = capabilities
  const isSideways = rotation % 180 !== 0
  const length =
    !roll || roll.shape === 'tape' ? 30 : isSideways ? roll.width : Math.max(10, roll.height)
  const lengthMm = roll?.mediaType === 'continuous' ? Math.max(TEST_PATTERN_MM, length) : length
  const pattern = createTestPattern(headWidthDots, mmToDots(lengthMm, dpi), dpi)
  // The driver turns every bitmap by `rotation`; the ruler has to end up along the head.
  if (rotation === 90) return rotateBitmap(pattern, 270)
  return rotation === 270 ? rotateBitmap(pattern, 90) : rotateBitmap(pattern, rotation)
}
