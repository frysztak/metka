import type { ContentContext } from '../content'
import { resolveText } from '../content'
import { getUnionBounds, resizeAround, roundMm } from '../geometry'
import { clampDocument, clampElement, clampTo } from '../limits'
import { isTextLike, type LabelDocument, type LabelElement, LIMITS, RANGES } from '../schema'
import { isTurned } from '../size'
import { layoutText, type TextMeasurer } from './text-layout'

const ANCHOR_X = { left: 0, center: 0.5, right: 1 } as const
const ANCHOR_Y = { top: 0, middle: 0.5, bottom: 1 } as const
const MIN_TAPE_LENGTH = 10

function hugText(
  element: LabelElement,
  measurer: TextMeasurer,
  context: ContentContext,
): LabelElement {
  if (!isTextLike(element) || element.fit !== 'hug') return element
  const layout = layoutText(resolveText(element, context), element, element, measurer)
  // Empty text keeps a caret-sized box, so that it can still be selected.
  const width = clampTo(roundMm(layout.width), [1, RANGES.side[1]])
  const height = clampTo(roundMm(layout.height), RANGES.side)
  if (width === element.width && height === element.height) return element
  // The box grows away from the side the text is aligned to.
  const anchor = [ANCHOR_X[element.align], ANCHOR_Y[element.verticalAlign]] as const
  return clampElement({ ...element, ...resizeAround(element, width, height, anchor) })
}

/**
 * Updates what depends on the content: boxes of `hug` text and the length of `autoLength` tapes.
 * Also brings every number into the range of the schema, so that the result can be saved.
 * Call it after every edit of text or text style and after loading. Returns the same object if
 * nothing changed.
 */
export function reflow(
  source: LabelDocument,
  measurer: TextMeasurer,
  context: ContentContext = {},
): LabelDocument {
  const document = clampDocument(source)
  const elements = document.elements.map((element) => hugText(element, measurer, context))
  const isChanged = elements.some((element, index) => element !== document.elements[index])
  const next = isChanged ? { ...document, elements } : document
  const { label, border } = next
  if (label.shape !== 'tape' || !label.autoLength) return next

  const bounds = getUnionBounds(elements.filter((element) => !element.hidden))
  if (!bounds) return next
  const end = isTurned(label) ? bounds.y + bounds.height : bounds.x + bounds.width
  const margin = Math.max(label.safeMargin, border ? border.offset + border.thickness : 0)
  const length = Math.min(LIMITS.labelMaxMm, Math.max(MIN_TAPE_LENGTH, end + margin))
  // Whole tenths, rounded up so that nothing is cut off.
  const width = Math.ceil(length * 10 - 0.001) / 10
  return width === label.width ? next : { ...next, label: { ...label, width } }
}
