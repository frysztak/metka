import { describe, expect, test } from 'bun:test'
import {
  alignElements,
  createDocument,
  createElement,
  duplicateElements,
  elementTypes,
  findDocumentProblem,
  getElement,
  handlePositions,
  isTextLike,
  type LabelDocument,
  labelSizePresets,
  LIMITS,
  migrateDocument,
  moveElements,
  patchElements,
  type ResizeHandle,
  resizeElement,
  rotateElementsBy,
  scaleTextElement,
  setElementRect,
  setLabel,
  setOrientation,
  updateElements,
} from '.'
import { reflow } from './render/reflow'
import { labelTemplates } from './templates'
import { fakeMeasurer } from './testing'

type Operation = (document: LabelDocument) => LabelDocument

const idsOf = (document: LabelDocument) => document.elements.map((element) => element.id)
const forEach =
  (operation: (document: LabelDocument, id: string) => LabelDocument): Operation =>
  (document) =>
    idsOf(document).reduce(operation, document)

const handles = Object.keys(handlePositions) as ResizeHandle[]
const points = [
  { x: 5000, y: 5000 },
  { x: -5000, y: -5000 },
  { x: 0, y: 0 },
]

const operations: Record<string, Operation> = {
  nothing: (document) => document,
  duplicate: (document) => duplicateElements(document, idsOf(document)).document,
  'move far away': (document) => moveElements(document, idsOf(document), 5000, -5000),
  rotate: (document) => rotateElementsBy(document, idsOf(document), 45),
  align: (document) => alignElements(document, idsOf(document), 'right'),
  'turn the label': (document) =>
    setOrientation(document, document.label.orientation === 'portrait' ? 'landscape' : 'portrait'),
  'long text': (document) =>
    patchElements(document, idsOf(document), { content: 'x'.repeat(5000) }),
  'large font': (document) => patchElements(document, idsOf(document), { fontSize: 500 }),
  'wrapped large font': (document) =>
    updateElements(document, idsOf(document), (element) =>
      isTextLike(element) ? { ...element, fontSize: 500, fit: 'wrap' } : element,
    ),
  'huge rectangle': forEach((document, id) =>
    setElementRect(document, id, { x: 5000, y: -5000, width: 5000, height: 5000 }),
  ),
  'empty rectangle': forEach((document, id) =>
    setElementRect(document, id, { x: 0, y: 0, width: 0, height: 0 }),
  ),
}
for (const handle of handles) {
  for (const point of points) {
    const name = `${handle} to ${point.x}`
    operations[`resize ${name}`] = forEach((document, id) =>
      resizeElement(document, id, handle, point),
    )
    operations[`resize in proportion ${name}`] = forEach((document, id) =>
      resizeElement(document, id, handle, point, { keepAspect: true }),
    )
    operations[`scale text ${name}`] = forEach((document, id) =>
      scaleTextElement(document, id, handle, point),
    )
  }
}

/** Element types with their defaults and at the ends of what can be entered. */
const extremes = createDocument({ shape: 'rect', width: 50, height: 30 }, [
  ...elementTypes.map((type) => createElement(type)),
  createElement('text', { content: 'x'.repeat(480) }),
  createElement('text', { content: 'Wide', fit: 'wrap', fontSize: 150, width: 900, height: 60 }),
  createElement('shape', { strokeWidth: 50, cornerRadius: 250, width: 1000, height: 1000 }),
  createElement('line', { width: 1000, height: 0.05 }),
])
const sources = [
  ['every type', extremes],
  ...labelTemplates.map((template) => [template.id, template.getDocument()] as const),
] as const

/** What the server would refuse. */
function getError(document: LabelDocument): string | null {
  try {
    migrateDocument(document)
    return null
  } catch (error) {
    return String(error)
  }
}

describe('edits stay within the limits', () => {
  test.each(sources)('%s on labels of all sizes', (_name, source) => {
    const failures: string[] = []
    for (const preset of labelSizePresets) {
      const { shape, mediaType, width, height } = preset
      const size = { shape, mediaType, width, height, autoLength: shape === 'tape' }
      const label = reflow(setLabel(source, size, { scaleContent: true }), fakeMeasurer)
      for (const [name, operation] of Object.entries(operations)) {
        const error = getError(reflow(operation(label), fakeMeasurer))
        if (error) failures.push(`${preset.id}, ${name}: ${error}`)
      }
    }
    expect(failures).toEqual([])
  })

  test('a line survives any change from one size to another', () => {
    const failures: string[] = []
    for (const from of labelSizePresets) {
      const document = createDocument(from, [createElement('line')])
      for (const to of labelSizePresets) {
        const { shape, width, height } = to
        const resized = setLabel(document, { shape, width, height }, { scaleContent: true })
        const error = getError(resized)
        if (error) failures.push(`${from.id} to ${to.id}: ${error}`)
      }
    }
    expect(failures).toEqual([])
  })

  test('the side opposite to the handle stays when an element reaches the largest size', () => {
    const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
      createElement('shape', { id: 'a', x: 10, y: 10, width: 10, height: 5 }),
      createElement('text', { id: 't', fit: 'wrap', x: 10, y: 10, width: 40, height: 5 }),
    ])
    const wide = resizeElement(document, 'a', 'e', { x: 5000, y: 0 })
    expect(getElement(wide, 'a')).toMatchObject({ x: 10, width: 1000 })
    const text = getElement(scaleTextElement(document, 't', 'se', { x: 5000, y: 5000 }), 't')
    expect(text?.x).toBe(10)
    expect(text?.width).toBeLessThanOrEqual(1000)
    expect(text?.width).toBeGreaterThan(980)
  })
})

test('names what cannot be saved', () => {
  const good = createElement('text')
  const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
    good,
    createElement('line', { id: 'bad', height: 0.01 }),
  ])
  expect(findDocumentProblem(document)).toEqual({ code: 'invalid', elementId: 'bad' })
  expect(findDocumentProblem({ ...document, elements: [good] })).toBe(null)
  const src = `data:image/png;base64,${'A'.repeat(LIMITS.imageDataUrlLength - 100)}`
  const elements = Array.from({ length: 5 }, () => createElement('image', { src }))
  expect(findDocumentProblem({ ...document, elements })).toEqual({
    code: 'too-large',
    elementId: null,
  })
})
