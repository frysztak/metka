import { type ActivePrinterInfo, useActivePrinter } from '@/features/print/api'
import { DEFAULT_TAPE_LENGTH, type LabelDefinition, type LabelShape } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'

export interface LoadedRoll extends Pick<
  LabelDefinition,
  'shape' | 'width' | 'height' | 'mediaType'
> {
  /** `false`: the printer reported equal sides, so the labels are squares or circles. */
  isShapeCertain: boolean
}

export function toLoadedRoll(roll: NonNullable<ActivePrinterInfo['roll']>): LoadedRoll {
  const { shape, widthMm, heightMm, mediaType, isShapeCertain = true } = roll
  // A tape has no length of its own; this is where a label on it starts.
  return {
    shape,
    width: shape === 'tape' ? DEFAULT_TAPE_LENGTH : widthMm,
    height: heightMm,
    mediaType,
    isShapeCertain,
  }
}

/** Shapes the labels on the roll may have. */
export function getPossibleShapes({ shape, isShapeCertain }: LoadedRoll): LabelShape[] {
  return isShapeCertain ? [shape] : ['rect', 'round']
}

/** The roll as a label of the given shape, unless the roll cannot have that. */
export function withShape(roll: LoadedRoll, shape: LabelShape): LoadedRoll {
  return getPossibleShapes(roll).includes(shape) ? { ...roll, shape } : roll
}

/** `50 × 30 mm`, `40 mm round`; `40 × 40 mm` if the shape is not known. */
export function getRollSizeName(roll: LoadedRoll, units: Parameters<typeof getSizeName>[1]) {
  return getSizeName(roll.isShapeCertain ? roll : { ...roll, shape: 'rect' }, units)
}

/** The active printer and the size of a label for the roll in it. */
export function usePrinterRoll() {
  const printer = useActivePrinter()
  return { printer, roll: printer?.roll ? toLoadedRoll(printer.roll) : null }
}
