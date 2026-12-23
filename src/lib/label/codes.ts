/** Barcode and QR code validation and encoding into modules. No drawing here. */
import JsBarcode from 'jsbarcode'
import { encode as encodeQrMatrix } from 'uqr'
import type { ErrorCorrection, Symbology } from './schema'

export type CodeIssue =
  | 'empty'
  /** Contains characters the symbology cannot encode. */
  | 'invalid-characters'
  | 'invalid-length'
  | 'invalid-check-digit'
  | 'too-long'

const JSBARCODE_FORMATS: Record<Symbology, string> = {
  code128: 'CODE128',
  ean13: 'EAN13',
  ean8: 'EAN8',
  upca: 'UPC',
  code39: 'CODE39',
  itf: 'ITF',
}

/** Number of digits including the check digit. */
const FIXED_LENGTHS: Partial<Record<Symbology, number>> = { ean13: 13, ean8: 8, upca: 12 }

/** Longer ones are too wide for any label. */
const MAX_BARCODE_LENGTH = 80

/** GS1 check digit for a number without it. */
export function getCheckDigit(digits: string): string {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits.charAt(digits.length - 1 - i)) * (i % 2 === 0 ? 3 : 1)
  }
  return String((10 - (sum % 10)) % 10)
}

/** EAN and UPC values may be given with or without their check digit. */
export function validateBarcode(symbology: Symbology, value: string): CodeIssue | null {
  if (value === '') return 'empty'
  const length = FIXED_LENGTHS[symbology]
  if (length !== undefined) {
    if (!/^\d+$/.test(value)) return 'invalid-characters'
    if (value.length !== length && value.length !== length - 1) return 'invalid-length'
    if (value.length === length && getCheckDigit(value.slice(0, -1)) !== value.slice(-1)) {
      return 'invalid-check-digit'
    }
    return null
  }
  const allowed = { code128: /^[\x20-\x7e]+$/, code39: /^[0-9A-Z\-. $/+%]+$/, itf: /^\d+$/ }
  if (symbology === 'code128' || symbology === 'code39' || symbology === 'itf') {
    if (!allowed[symbology].test(value)) return 'invalid-characters'
  }
  if (value.length > MAX_BARCODE_LENGTH) return 'too-long'
  // Digits are encoded in pairs.
  if (symbology === 'itf' && value.length % 2 !== 0) return 'invalid-length'
  return null
}

export interface EncodedBarcode {
  /** Total width in modules, without quiet zones. */
  modules: number
  /** Dark bars as [offset, width] in modules. */
  bars: [offset: number, width: number][]
  /** Human-readable text, including the check digit. */
  text: string
}

/** `null` if the value is not valid, see `validateBarcode`. */
export function encodeBarcode(symbology: Symbology, value: string): EncodedBarcode | null {
  if (validateBarcode(symbology, value)) return null
  // Given a plain object, JsBarcode stores the encoding in it instead of drawing.
  const target: { encodings?: { data: string; text: string }[] } = {}
  JsBarcode(target, value, { format: JSBARCODE_FORMATS[symbology], flat: true })
  const data = target.encodings?.map((encoding) => encoding.data).join('') ?? ''
  const bars = [...data.matchAll(/1+/g)].map((match): [number, number] => [
    match.index,
    match[0].length,
  ])
  const digits = FIXED_LENGTHS[symbology]
  const hasCheckDigit = digits === undefined || value.length === digits
  return { modules: data.length, bars, text: hasCheckDigit ? value : value + getCheckDigit(value) }
}

/** Bytes that fit into the largest QR code (version 40). */
const QR_CAPACITY: Record<ErrorCorrection, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 }

export function validateQr(value: string, errorCorrection: ErrorCorrection): CodeIssue | null {
  if (value === '') return 'empty'
  // Half of an emoji, e.g. from a file cut in the middle. The encoder throws on it.
  if (/\p{Surrogate}/u.test(value)) return 'invalid-characters'
  return new TextEncoder().encode(value).length > QR_CAPACITY[errorCorrection] ? 'too-long' : null
}

/** Rows of modules, `true` is dark, without the quiet zone. `null` if the value is not valid. */
export function encodeQr(value: string, errorCorrection: ErrorCorrection): boolean[][] | null {
  if (validateQr(value, errorCorrection)) return null
  return encodeQrMatrix(value, { ecc: errorCorrection, border: 0 }).data
}
