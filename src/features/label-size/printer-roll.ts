import { type ActivePrinterInfo, useActivePrinter } from '@/features/print/api'
import { DEFAULT_TAPE_LENGTH, type LabelDefinition } from '@/lib/label'

export type LoadedRoll = Pick<LabelDefinition, 'shape' | 'width' | 'height' | 'mediaType'>

export function toLoadedRoll(roll: NonNullable<ActivePrinterInfo['roll']>): LoadedRoll {
  const { shape, widthMm, heightMm, mediaType } = roll
  // A tape has no length of its own; this is where a label on it starts.
  return {
    shape,
    width: shape === 'tape' ? DEFAULT_TAPE_LENGTH : widthMm,
    height: heightMm,
    mediaType,
  }
}

/** The active printer and the size of a label for the roll in it. */
export function usePrinterRoll() {
  const printer = useActivePrinter()
  return { printer, roll: printer?.roll ? toLoadedRoll(printer.roll) : null }
}
