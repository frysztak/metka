import type { LabelDefinition, LabelShape, MediaType } from './schema'
import { formatNumber, toDisplayUnit, type UnitSystem } from './units'

export interface Size {
  width: number
  height: number
}

/**
 * Whether the canvas is turned by 90 degrees against the media. A tape runs along its length in
 * landscape, however short it is: comparing its sides would swap the axes of short ones.
 */
export function isTurned(
  label: Pick<LabelDefinition, 'shape' | 'width' | 'height' | 'orientation'>,
): boolean {
  const { shape, width, height, orientation } = label
  if (shape === 'tape') return orientation === 'portrait'
  return shape === 'rect' && width !== height && width > height !== (orientation === 'landscape')
}

/** The area elements are placed on, after applying the orientation. */
export function getCanvasSize(
  label: Pick<LabelDefinition, 'shape' | 'width' | 'height' | 'orientation'>,
): Size {
  const { shape, width, height } = label
  if (shape === 'round') return { width, height: width }
  return isTurned(label) ? { width: height, height: width } : { width, height }
}

/**
 * Clockwise rotation from the canvas to the raster that goes to a printer whose driver itself rotates
 * by `driverRotation`. Undoes `orientation`, and turns tapes so that they feed lengthwise.
 */
export function getPrintRotation(label: LabelDefinition, driverRotation = 0): 0 | 90 | 180 | 270 {
  const alongFeed = label.shape === 'tape' && driverRotation % 180 === 0
  if (isTurned(label)) return alongFeed ? 0 : 270
  return alongFeed ? 90 : 0
}

export interface LabelSizePreset {
  id: string
  /** Shown under "Start from a blank label" on Home. */
  featured: boolean
  shape: LabelShape
  mediaType: MediaType
  width: number
  height: number
}

/** Length of a new tape label before anything is on it. */
export const DEFAULT_TAPE_LENGTH = 40

const preset = (
  shape: LabelShape,
  mediaType: MediaType,
  width: number,
  height: number,
  featured = false,
): LabelSizePreset => ({
  id:
    shape === 'tape'
      ? `tape-${height}`
      : shape === 'round'
        ? `round-${width}`
        : `${width}x${height}`,
  featured,
  shape,
  mediaType,
  width,
  height,
})
const rect = (width: number, height: number, featured?: boolean) =>
  preset('rect', 'gap', width, height, featured)
const round = (diameter: number, featured?: boolean) =>
  preset('round', 'gap', diameter, diameter, featured)
const tape = (width: number, featured?: boolean) =>
  preset('tape', 'continuous', DEFAULT_TAPE_LENGTH, width, featured)

export const labelSizePresets: readonly LabelSizePreset[] = [
  rect(50, 30, true),
  rect(40, 30, true),
  round(40, true),
  tape(12, true),
  rect(25, 15),
  rect(30, 20),
  rect(40, 12),
  rect(40, 14),
  rect(40, 20),
  rect(40, 40),
  rect(40, 60),
  rect(50, 20),
  rect(50, 40),
  rect(50, 50),
  rect(50, 70),
  rect(50, 80),
  rect(57, 32),
  rect(60, 40),
  rect(62, 29),
  rect(70, 40),
  rect(70, 80),
  rect(80, 50),
  rect(80, 60),
  rect(89, 36),
  rect(100, 50),
  rect(100, 100),
  rect(100, 150),
  round(20),
  round(30),
  round(50),
  tape(6),
  tape(9),
  tape(15),
  tape(18),
  tape(24),
  tape(50),
]

export function createLabelDefinition(
  size: Pick<LabelDefinition, 'shape' | 'width' | 'height'> & Partial<LabelDefinition>,
): LabelDefinition {
  const { shape, width } = size
  const height = shape === 'round' ? width : size.height
  const isTape = shape === 'tape'
  // Small labels cannot afford the usual 2 mm.
  const safeMargin = isTape || Math.min(width, height) < 20 ? 1 : 2
  // Property by property, because presets carry more than belongs into a document.
  return {
    shape,
    width,
    height,
    orientation: size.orientation ?? (!isTape && height > width ? 'portrait' : 'landscape'),
    mediaType: size.mediaType ?? (isTape ? 'continuous' : 'gap'),
    safeMargin: size.safeMargin ?? safeMargin,
    cornerRadius: size.cornerRadius ?? (shape === 'rect' ? 1.5 : 0),
    autoLength: size.autoLength ?? isTape,
  }
}

/** Media sizes count as equal within this tolerance; printers report them rounded. */
const SIZE_TOLERANCE_MM = 1

/** "Fits my printer": whether the label can be printed on the loaded roll without cutting it off. */
export function fitsRoll(
  label: Pick<LabelDefinition, 'shape' | 'width' | 'height'>,
  roll: Pick<LabelDefinition, 'shape' | 'width' | 'height'>,
): boolean {
  if (label.shape !== roll.shape) return false
  const sameHeight = Math.abs(label.height - roll.height) <= SIZE_TOLERANCE_MM
  if (label.shape === 'tape') return sameHeight
  return sameHeight && Math.abs(label.width - roll.width) <= SIZE_TOLERANCE_MM
}

/** Language-independent dimensions: `50 × 30 mm`, `⌀ 40 mm`, `12 mm`. Names: `getSizeName`. */
export function formatDimensions(
  label: Pick<LabelDefinition, 'shape' | 'width' | 'height'>,
  units: UnitSystem,
  locale?: string,
): string {
  const number = (mm: number) => formatNumber(toDisplayUnit(mm, units), locale)
  if (label.shape === 'round') return `⌀ ${number(label.width)} ${units}`
  if (label.shape === 'tape') return `${number(label.height)} ${units}`
  return `${number(label.width)} × ${number(label.height)} ${units}`
}
