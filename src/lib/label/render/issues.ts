import { type CodeIssue, validateBarcode, validateQr } from '../codes'
import { type ContentContext, resolveText } from '../content'
import { getBounds } from '../geometry'
import { getIconPaths } from '../icons'
import { isTextLike, type LabelDocument, type LabelElement } from '../schema'
import { getCanvasSize } from '../size'
import { getLoadedImage } from './images'
import { findCrowdedCodes } from './quiet-zone'
import { layoutBarcode, layoutQr } from './scene'
import { layoutText, type TextMeasurer } from './text-layout'

export type IssueCode =
  | `code-${CodeIssue}`
  /** A module would be smaller than one printer dot. Enlarge the element or shorten the value. */
  | 'code-too-small'
  /** Codes at other than right angles have ragged edges and scan badly. */
  | 'code-tilted'
  | 'text-overflow'
  /** Something is too close to the code, or it is too close to the edge. */
  | 'code-crowded'
  | 'image-broken'
  /** It cannot be drawn at all. */
  | 'element-broken'
  | 'icon-unknown'
  /** A part is beyond the edge of the label. */
  | 'outside-label'

export interface LabelIssue {
  elementId: string
  code: IssueCode
  /** `error`: the element is missing or unusable in print. */
  severity: 'error' | 'warning'
}

export interface IssueOptions extends ContentContext {
  dpi: number
  /** Needed to detect overflowing text; pass `canvasMeasurer` once fonts are loaded. */
  measurer?: TextMeasurer
}

/** Everything that would keep a label from printing as intended. Hidden elements are ignored. */
export function getLabelIssues(document: LabelDocument, options: IssueOptions): LabelIssue[] {
  const crowded = findCrowdedCodes(document, options)
  const getCodes = (element: LabelElement): IssueCode[] => {
    try {
      const codes = getElementIssues(document, element, options)
      return crowded.has(element.id) ? [...codes, 'code-crowded'] : codes
    } catch {
      return ['element-broken']
    }
  }
  return document.elements.flatMap((element) =>
    element.hidden
      ? []
      : getCodes(element).map((code): LabelIssue => ({
          elementId: element.id,
          code,
          severity: isWarning(code) ? 'warning' : 'error',
        })),
  )
}

const isWarning = (code: IssueCode) =>
  code === 'code-tilted' ||
  code === 'code-crowded' ||
  code === 'text-overflow' ||
  code === 'outside-label'

function getElementIssues(
  document: LabelDocument,
  element: LabelElement,
  options: IssueOptions,
): IssueCode[] {
  const issues: IssueCode[] = []
  if (element.type === 'barcode' || element.type === 'qr') {
    const issue =
      element.type === 'barcode'
        ? validateBarcode(element.symbology, element.value)
        : validateQr(element.value, element.errorCorrection)
    if (issue) return [`code-${issue}`]
    const moduleDots =
      element.type === 'barcode'
        ? layoutBarcode(element, options.dpi)?.code.moduleDots
        : layoutQr(element, options.dpi)?.moduleDots
    if (moduleDots === 0) issues.push('code-too-small')
    if (element.rotation % 90 !== 0) issues.push('code-tilted')
  }
  if (element.type === 'icon' && !getIconPaths(element.icon)) issues.push('icon-unknown')
  if (element.type === 'image' && getLoadedImage(element.src) === null) issues.push('image-broken')
  if (isTextLike(element) && options.measurer && element.fit !== 'hug') {
    const text = resolveText(element, options)
    if (layoutText(text, element, element, options.measurer).overflows) issues.push('text-overflow')
  }
  // Shapes are often drawn over the edge on purpose, to get a border without a white rim.
  if (element.type !== 'shape' && element.type !== 'line') {
    const canvas = getCanvasSize(document.label)
    const b = getBounds(element)
    const tolerance = 0.05
    const isOutside =
      b.x < -tolerance ||
      b.y < -tolerance ||
      b.x + b.width > canvas.width + tolerance ||
      b.y + b.height > canvas.height + tolerance
    if (isOutside) issues.push('outside-label')
  }
  return issues
}
