/** Which labels are in the printer, and whether a label goes with them. */
import {
  fitsRoll,
  getCanvasSize,
  getPrintRotation,
  type LabelDefinition,
  type LabelDocument,
  type LabelSizePreset,
  labelSizePresets,
  setLabel,
} from '@/lib/label'
import type { DriverCapabilities, LabelSize, PrinterStatus } from '@/lib/printing'
import type { SavedPrinter } from './connections'

export type Roll = NonNullable<SavedPrinter['roll']>

export interface LoadedRoll {
  roll: Roll | null
  /** The printer itself reported the size, as opposed to the user choosing it. */
  isDetected: boolean
  /** `false` if the shape of `roll` is a guess, because the reported size fits several. */
  isShapeCertain: boolean
}

const TOLERANCE_MM = 1
const isClose = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE_MM

export function toRoll({ shape, width, height, mediaType }: Roll | LabelSizePreset): Roll {
  return { shape, width, height, mediaType }
}

export function getRollKey({ shape, width, height, mediaType }: Roll): string {
  // The preset length of a tape says nothing about the roll.
  return `${shape}:${shape === 'tape' ? '' : width}x${height}:${mediaType}`
}

const isSameSize = ({ widthMm, heightMm }: LabelSize, roll: Roll | null) =>
  roll !== null && isClose(roll.width, widthMm) && isClose(roll.height, heightMm)

/**
 * A printer only reports width and height; shape and media type come from the user's last choice. For
 * another size than that, equal sides may be a square or a circle: then the last choice is the best
 * guess, too, since people tend to keep to one kind of roll. Anything else cannot be round.
 */
export function rollFromSize({ widthMm, heightMm }: LabelSize, chosen: Roll | null): Roll {
  if (chosen && isSameSize({ widthMm, heightMm }, chosen)) return chosen
  const isRound = chosen?.shape === 'round' && isClose(widthMm, heightMm)
  return {
    shape: isRound ? 'round' : 'rect',
    width: widthMm,
    height: isRound ? widthMm : heightMm,
    mediaType: chosen?.mediaType ?? 'gap',
  }
}

export function getLoadedRoll(chosen: Roll | null, status: PrinterStatus): LoadedRoll {
  const { loadedLabel } = status
  if (!loadedLabel) return { roll: chosen, isDetected: false, isShapeCertain: true }
  return {
    roll: rollFromSize(loadedLabel, chosen),
    isDetected: true,
    isShapeCertain:
      isSameSize(loadedLabel, chosen) || !isClose(loadedLabel.widthMm, loadedLabel.heightMm),
  }
}

/** Size of the print as it leaves the printer: across the print head and along the feed. */
export function getPrintSize(
  label: LabelDefinition,
  driverRotation: DriverCapabilities['rotation'] = 0,
): { acrossMm: number; alongMm: number } {
  const { width, height } = getCanvasSize(label)
  const isTurned = (getPrintRotation(label, driverRotation) + driverRotation) % 180 !== 0
  return isTurned ? { acrossMm: height, alongMm: width } : { acrossMm: width, alongMm: height }
}

export function matchesRoll(
  label: LabelDefinition,
  { roll, isDetected }: Pick<LoadedRoll, 'roll' | 'isDetected'>,
): boolean {
  if (!roll || fitsRoll(label, roll)) return true
  // Nothing to align with on a continuous roll: any length will do if the width is right.
  if (roll.mediaType === 'continuous' && label.shape !== 'round') {
    const rollWidth = roll.shape === 'tape' ? roll.height : roll.width
    if (isClose(getPrintSize(label).acrossMm, rollWidth)) return true
  }
  // The shape of a reported roll is unknown.
  return isDetected && isClose(label.width, roll.width) && isClose(label.height, roll.height)
}

/** The label scaled to another roll. Pass a prepared document if the length of a tape is automatic. */
export function fitToRoll(document: LabelDocument, roll: Roll): LabelDocument {
  const { label } = document
  if (roll.shape !== 'tape') return setLabel(document, toRoll(roll), { scaleContent: true })
  // As long as the design needs once it is as wide as the tape, whichever way it is laid out.
  const { width, height } = getCanvasSize(label)
  const ratio = label.orientation === 'portrait' ? height / width : width / height
  const length = Math.round(ratio * roll.height * 10) / 10
  return setLabel(document, { ...toRoll(roll), width: length }, { scaleContent: true })
}

/** Built-in sizes the printer can take, the common ones first. All of them without a driver. */
export function getRollPresets(capabilities: DriverCapabilities | null): LabelSizePreset[] {
  const fitting = labelSizePresets.filter((preset) => fitsPrinter(preset, capabilities))
  return [...fitting.filter((preset) => preset.featured), ...fitting.filter((p) => !p.featured)]
}

export function fitsPrinter(roll: Roll, capabilities: DriverCapabilities | null): boolean {
  if (!capabilities) return true
  const { min, max } = capabilities.mediaWidthMm
  const isSideways = roll.shape === 'tape' || capabilities.rotation % 180 !== 0
  const across = isSideways ? roll.height : roll.width
  return across >= min && across <= max
}
