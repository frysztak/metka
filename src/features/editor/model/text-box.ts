import {
  getElement,
  isTextLike,
  type LabelDocument,
  type LabelElement,
  resizeAround,
  resolveText,
  updateElements,
} from '@/lib/label'
import { layoutText, type TextMeasurer } from '@/lib/label/render/text-layout'

const ANCHOR_Y = { top: 0, middle: 0.5, bottom: 1 } as const

function getTextHeight(element: LabelElement, measurer: TextMeasurer): number | null {
  if (!isTextLike(element)) return null
  return layoutText(resolveText(element), element, element, measurer).height
}

/**
 * Keeps the height of wrapping text in step with its content after an edit (`before` -> `after`):
 * a box that was exactly as high as its text stays so, a higher one only grows when it has to.
 */
export function followTextHeight(
  before: LabelDocument,
  after: LabelDocument,
  ids: readonly string[],
  measurer: TextMeasurer,
): LabelDocument {
  return updateElements(after, ids, (element) => {
    if (!isTextLike(element) || element.fit !== 'wrap') return element
    const height = getTextHeight(element, measurer)
    const previous = getElement(before, element.id)
    if (height === null || !previous) return element
    const previousHeight = getTextHeight(previous, measurer) ?? 0
    const wasTight =
      isTextLike(previous) &&
      (previous.fit === 'hug' || Math.abs(previous.height - previousHeight) < 0.05)
    if (!wasTight && height <= element.height + 0.01) return element
    const anchor = [0.5, ANCHOR_Y[element.verticalAlign]] as const
    return { ...element, ...resizeAround(element, element.width, height, anchor) }
  })
}
