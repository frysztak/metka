/** Translated names of things in the document model. Call these during render, never at module level. */
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import type { ContentContext } from './content'
import { resolveText } from './content'
import { createElement } from './document'
import { getIconName } from './icon-names'
import type { IssueCode } from './render/issues'
import {
  type ElementOf,
  type ElementType,
  type FontWeight,
  isTextLike,
  type LabelDefinition,
  type LabelElement,
  type LabelShape,
  type MediaType,
  type Symbology,
} from './schema'
import { formatDimensions } from './size'
import type { UnitSystem } from './units'

const elementTypeNames: Record<ElementType, () => string> = {
  text: m.element_text,
  barcode: m.element_barcode,
  qr: m.element_qr,
  image: m.element_image,
  shape: m.element_shape,
  icon: m.element_icon,
  date: m.element_date,
  serial: m.element_serial,
  line: m.element_line,
}
const shapeNames: Record<LabelShape, () => string> = {
  rect: m.label_shape_rect,
  round: m.label_shape_round,
  tape: m.label_shape_tape,
}
const mediaTypeNames: Record<MediaType, () => string> = {
  gap: m.media_type_gap,
  continuous: m.media_type_continuous,
  'black-mark': m.media_type_black_mark,
}
const weightNames: Record<FontWeight, () => string> = {
  400: m.font_weight_regular,
  500: m.font_weight_medium,
  600: m.font_weight_semibold,
  700: m.font_weight_bold,
}
const issueMessages: Record<IssueCode, () => string> = {
  'code-empty': m.issue_code_empty,
  'code-invalid-characters': m.issue_code_invalid_characters,
  'code-invalid-length': m.issue_code_invalid_length,
  'code-invalid-check-digit': m.issue_code_invalid_check_digit,
  'code-too-long': m.issue_code_too_long,
  'code-too-small': m.issue_code_too_small,
  'code-tilted': m.issue_code_tilted,
  'text-overflow': m.issue_text_overflow,
  'code-crowded': m.editor_issue_code_crowded,
  'element-broken': m.editor_issue_element_broken,
  'image-broken': m.issue_image_broken,
  'icon-unknown': m.issue_icon_unknown,
  'outside-label': m.issue_outside_label,
}

/** Proper names, the same in every language. */
export const symbologyNames: Record<Symbology, string> = {
  code128: 'Code 128',
  ean13: 'EAN-13',
  ean8: 'EAN-8',
  upca: 'UPC-A',
  code39: 'Code 39',
  itf: 'ITF',
}

export const getElementTypeName = (type: ElementType) => elementTypeNames[type]()
export const getShapeName = (shape: LabelShape) => shapeNames[shape]()
export const getMediaTypeName = (type: MediaType) => mediaTypeNames[type]()
export const getFontWeightName = (weight: FontWeight) => weightNames[weight]()
export const getIssueMessage = (code: IssueCode) => issueMessages[code]()

const MAX_EXCERPT = 30

/** `EAN-13 · 5901234123457`: several codes on a label can only be told apart by their content. */
function getCodeName(type: string, value: string): string {
  const text = value.trim().replace(/\s+/g, ' ')
  if (text === '') return type
  const characters = Array.from(text)
  const isLong = characters.length > MAX_EXCERPT
  return `${type} · ${isLong ? `${characters.slice(0, MAX_EXCERPT).join('')}…` : text}`
}

/** Name in the layer list: the one given by the user, else from the content, else the type. */
export function getLayerName(element: LabelElement, context?: ContentContext): string {
  if (element.name !== '') return element.name
  if (isTextLike(element)) {
    const firstLine = resolveText(element, context).trim().split('\n')[0]
    if (firstLine) return firstLine
  }
  if (element.type === 'barcode')
    return getCodeName(symbologyNames[element.symbology], element.value)
  if (element.type === 'qr') return getCodeName(getElementTypeName('qr'), element.value)
  const iconName = element.type === 'icon' ? getIconName(element.icon) : null
  return iconName ?? getElementTypeName(element.type)
}

/** `50 × 30 mm`, `40 mm round`, `12 mm tape`, with the user's units and decimal separator. */
export function getSizeName(
  label: Pick<LabelDefinition, 'shape' | 'width' | 'height'>,
  units: UnitSystem,
): string {
  const dimensions = formatDimensions(label, units, getLocale())
  if (label.shape === 'round') return m.label_size_round({ size: dimensions.replace('⌀ ', '') })
  if (label.shape === 'tape') return m.label_size_tape({ size: dimensions })
  return dimensions
}

/** `createElement` with initial content in the language of the app. */
export function createLocalizedElement<T extends ElementType>(type: T): ElementOf<T> {
  const element = createElement(type)
  const localized: LabelElement =
    element.type === 'text'
      ? { ...element, content: m.element_text() }
      : element.type === 'date'
        ? { ...element, locale: getLocale() }
        : element
  // The type is unchanged, which TypeScript cannot follow through the union.
  return localized as ElementOf<T>
}
