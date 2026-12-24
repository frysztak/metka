/** Keeps documents within what the schema allows, so that every edit can be saved. */
import {
  isTextLike,
  type LabelBorder,
  type LabelDefinition,
  type LabelDocument,
  labelDocumentSchema,
  type LabelElement,
  LIMITS,
  RANGES,
} from './schema'

export const clampTo = (value: number, [min, max]: readonly [number, number]): number =>
  Math.min(Math.max(value, min), max)

/** The same object if nothing has to change. */
export function clampElement(element: LabelElement): LabelElement {
  const box = {
    x: clampTo(element.x, RANGES.position),
    y: clampTo(element.y, RANGES.position),
    width: clampTo(element.width, RANGES.side),
    height: clampTo(element.height, RANGES.side),
  }
  const isBoxFine =
    box.x === element.x &&
    box.y === element.y &&
    box.width === element.width &&
    box.height === element.height
  if (isTextLike(element)) {
    const fontSize = clampTo(element.fontSize, RANGES.fontSize)
    return isBoxFine && fontSize === element.fontSize ? element : { ...element, ...box, fontSize }
  }
  if (element.type === 'shape') {
    const strokeWidth = clampTo(element.strokeWidth, RANGES.outlineWidth)
    const cornerRadius = clampTo(element.cornerRadius, RANGES.shapeCornerRadius)
    const isFine =
      isBoxFine && strokeWidth === element.strokeWidth && cornerRadius === element.cornerRadius
    return isFine ? element : { ...element, ...box, strokeWidth, cornerRadius }
  }
  return isBoxFine ? element : { ...element, ...box }
}

export function clampLabel(label: LabelDefinition): LabelDefinition {
  const width = clampTo(label.width, RANGES.labelSide)
  const height = clampTo(label.height, RANGES.labelSide)
  const safeMargin = clampTo(label.safeMargin, RANGES.safeMargin)
  const cornerRadius = clampTo(label.cornerRadius, RANGES.labelCornerRadius)
  const isFine =
    width === label.width &&
    height === label.height &&
    safeMargin === label.safeMargin &&
    cornerRadius === label.cornerRadius
  return isFine ? label : { ...label, width, height, safeMargin, cornerRadius }
}

export function clampBorder(border: LabelBorder): LabelBorder {
  const offset = clampTo(border.offset, RANGES.borderOffset)
  const thickness = clampTo(border.thickness, RANGES.borderThickness)
  const isFine = offset === border.offset && thickness === border.thickness
  return isFine ? border : { offset, thickness }
}

/** The same object if nothing has to change. Part of `reflow`, so it applies to every edit. */
export function clampDocument(document: LabelDocument): LabelDocument {
  const label = clampLabel(document.label)
  const border = document.border && clampBorder(document.border)
  const elements = document.elements.map(clampElement)
  const isFine =
    label === document.label &&
    border === document.border &&
    elements.every((element, index) => element === document.elements[index])
  return isFine ? document : { ...document, label, border, elements }
}

export interface DocumentProblem {
  code: 'invalid' | 'too-large'
  /** The element at fault, if it is a single one. */
  elementId: string | null
}

/** Why the server would refuse a document. `null` if it would not. */
export function findDocumentProblem(document: LabelDocument): DocumentProblem | null {
  const result = labelDocumentSchema.safeParse(document)
  if (!result.success) {
    const [root, index] = result.error.issues[0]?.path ?? []
    const element =
      root === 'elements' && typeof index === 'number' ? document.elements[index] : undefined
    return { code: 'invalid', elementId: element?.id ?? null }
  }
  const isTooLarge = JSON.stringify(document).length > LIMITS.documentLength
  return isTooLarge ? { code: 'too-large', elementId: null } : null
}
