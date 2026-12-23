export const MM_PER_INCH = 25.4
export const POINTS_PER_INCH = 72

export const unitSystems = ['mm', 'in'] as const
export type UnitSystem = (typeof unitSystems)[number]

export const mmToInches = (mm: number) => mm / MM_PER_INCH
export const inchesToMm = (inches: number) => inches * MM_PER_INCH
export const pointsToMm = (points: number) => (points * MM_PER_INCH) / POINTS_PER_INCH
export const mmToPoints = (mm: number) => (mm * POINTS_PER_INCH) / MM_PER_INCH
export const mmToPixels = (mm: number, pixelsPerMm: number) => mm * pixelsPerMm
export const pixelsToMm = (pixels: number, pixelsPerMm: number) => pixels / pixelsPerMm
export const pixelsPerMm = (dpi: number) => dpi / MM_PER_INCH
/** Whole dots of a raster that covers `mm`. */
export const mmToDots = (mm: number, dpi: number) => Math.max(1, Math.round(mm * pixelsPerMm(dpi)))

const DECIMALS = { mm: 1, in: 2 } as const

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  // `+ 0` turns -0 into 0.
  return Math.round(value * factor) / factor + 0
}

/** Millimetres to a number in the user's unit, rounded for display (0.1 mm, 0.01 in). */
export function toDisplayUnit(mm: number, units: UnitSystem): number {
  return roundTo(units === 'mm' ? mm : mmToInches(mm), DECIMALS[units])
}

export function fromDisplayUnit(value: number, units: UnitSystem): number {
  return units === 'mm' ? value : inchesToMm(value)
}

/** `2.8 mm`, `1.97 in`. `locale` only affects the decimal separator. */
export function formatLength(mm: number, units: UnitSystem, locale?: string): string {
  return `${formatNumber(toDisplayUnit(mm, units), locale)} ${units}`
}

export function formatNumber(value: number, locale?: string): string {
  return value.toLocaleString(locale ?? 'en', { useGrouping: false, maximumFractionDigits: 3 })
}

/**
 * Parses what a user types into a length field: `2.8`, `2,8`, `2.8 mm`, `0.5in`, `1/2"`. A number
 * without a unit is in `units`. Returns millimetres, or `null` if it is not a length.
 */
export function parseLength(input: string, units: UnitSystem): number | null {
  const match = /^\s*(-?\d*[.,]?\d+)(?:\s*\/\s*(\d+))?\s*(mm|cm|in|"|″)?\s*$/i.exec(input)
  if (!match?.[1]) return null
  const value = Number(match[1].replace(',', '.')) / Number(match[2] ?? 1)
  if (!Number.isFinite(value)) return null
  const unit = match[3]?.toLowerCase()
  if (unit === 'cm') return value * 10
  return fromDisplayUnit(value, unit === undefined ? units : unit === 'mm' ? 'mm' : 'in')
}
