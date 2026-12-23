/** State of the label size dialog without React. Lengths keep what the user typed. */
import {
  createLabelDefinition,
  DEFAULT_TAPE_LENGTH,
  formatLength,
  formatNumber,
  type LabelDefinition,
  type LabelShape,
  LIMITS,
  type MediaType,
  mmToInches,
  parseLength,
  roundMm,
  toDisplayUnit,
  type UnitSystem,
} from '@/lib/label'

/** `mm` belongs to `text`. It is not parsed back from it, because 50 mm shows as 1.97 in. */
export interface LengthValue {
  text: string
  /** `null`: `text` is not a length. */
  mm: number | null
}

export interface SizeDraft {
  /** For tapes empty means automatic. */
  width: LengthValue
  height: LengthValue
  safeMargin: LengthValue
  mediaType: MediaType
}

export type LengthError = 'number' | 'range'
export type DraftErrors = Partial<Record<'width' | 'height' | 'safeMargin', LengthError>>

export function toLengthValue(mm: number, units: UnitSystem, locale?: string): LengthValue {
  return { text: formatNumber(toDisplayUnit(mm, units), locale), mm }
}

export function parseLengthValue(text: string, units: UnitSystem): LengthValue {
  const mm = parseLength(text, units)
  return { text, mm: mm === null ? null : roundMm(mm) }
}

export function toDraft(label: LabelDefinition, units: UnitSystem, locale?: string): SizeDraft {
  return {
    width: label.autoLength ? { text: '', mm: null } : toLengthValue(label.width, units, locale),
    height: toLengthValue(label.height, units, locale),
    safeMargin: toLengthValue(label.safeMargin, units, locale),
    mediaType: label.mediaType,
  }
}

const isAutoLength = (shape: LabelShape, draft: SizeDraft) =>
  shape === 'tape' && draft.width.text.trim() === ''

function checkSide({ mm }: LengthValue): LengthError | undefined {
  if (mm === null) return 'number'
  return mm < LIMITS.labelMinMm || mm > LIMITS.labelMaxMm ? 'range' : undefined
}

export function getDraftErrors(shape: LabelShape, draft: SizeDraft): DraftErrors {
  const errors: DraftErrors = {}
  const width = isAutoLength(shape, draft) ? undefined : checkSide(draft.width)
  const height = shape === 'round' ? undefined : checkSide(draft.height)
  if (width) errors.width = width
  if (height) errors.height = height

  const margin = draft.safeMargin.mm
  if (margin === null) errors.safeMargin = 'number'
  else if (margin < 0 || margin > MAX_MARGIN || margin * 2 >= getShortSide(shape, draft)) {
    errors.safeMargin = 'range'
  }
  return errors
}

const MAX_MARGIN = 50

/** Of the sides that are valid; infinite without any. */
function getShortSide(shape: LabelShape, draft: SizeDraft): number {
  const sides = [
    ...(isAutoLength(shape, draft) ? [] : [draft.width]),
    ...(shape === 'round' ? [] : [draft.height]),
  ]
  return Math.min(...sides.flatMap((side) => (checkSide(side) ? [] : (side.mm ?? []))))
}

/** The label described by a draft without errors, else `null`. Keeps what else `initial` has set. */
export function toLabelDefinition(
  shape: LabelShape,
  draft: SizeDraft,
  initial?: LabelDefinition,
): LabelDefinition | null {
  if (Object.keys(getDraftErrors(shape, draft)).length > 0) return null
  const autoLength = isAutoLength(shape, draft)
  const width = autoLength
    ? initial?.shape === 'tape'
      ? initial.width
      : DEFAULT_TAPE_LENGTH
    : draft.width.mm
  const height = shape === 'round' ? width : draft.height.mm
  const safeMargin = draft.safeMargin.mm
  if (width === null || height === null || safeMargin === null) return null

  const size = { shape, width, height, safeMargin, autoLength, mediaType: draft.mediaType }
  if (initial?.shape !== shape) return createLabelDefinition(size)
  const isSameDirection = initial.width >= initial.height === width >= height
  return createLabelDefinition({
    ...size,
    cornerRadius: Math.min(initial.cornerRadius, width / 2, height / 2),
    ...(isSameDirection ? { orientation: initial.orientation } : {}),
  })
}

/** Smallest and largest side, rounded so that typing exactly these values is accepted. */
export function formatSideLimits(units: UnitSystem, locale?: string): { min: string; max: string } {
  const { labelMinMm, labelMaxMm } = LIMITS
  if (units === 'mm') {
    return { min: formatLength(labelMinMm, 'mm'), max: formatLength(labelMaxMm, 'mm') }
  }
  const min = Math.ceil(mmToInches(labelMinMm) * 100) / 100
  const max = Math.floor(mmToInches(labelMaxMm) * 100) / 100
  return { min: `${formatNumber(min, locale)} in`, max: `${formatNumber(max, locale)} in` }
}

/** Like `formatSideLimits`, for the safe margin: it has to leave something of the label. */
export function formatMarginLimits(
  shape: LabelShape,
  draft: SizeDraft,
  units: UnitSystem,
  locale?: string,
): { min: string; max: string } {
  // `toDisplayUnit` rounds, possibly up.
  const convert = (mm: number) => (units === 'mm' ? mm : mmToInches(mm))
  const decimals = units === 'mm' ? 10 : 100
  const half = convert(getShortSide(shape, draft) / 2) * decimals
  // Exactly half is too much already.
  const steps = Math.min(Math.ceil(half) - 1, Math.floor(convert(MAX_MARGIN) * decimals))
  return { min: '0', max: `${formatNumber(steps / decimals, locale)} ${units}` }
}

/** Whether two sizes are the same choice for a new label. The length of an automatic tape is not. */
export function isSameSize(a: LabelDefinition, b: LabelDefinition): boolean {
  return (
    a.shape === b.shape &&
    a.height === b.height &&
    a.mediaType === b.mediaType &&
    a.safeMargin === b.safeMargin &&
    a.autoLength === b.autoLength &&
    (a.width === b.width || a.autoLength)
  )
}
