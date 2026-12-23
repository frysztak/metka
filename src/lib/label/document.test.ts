import { describe, expect, test } from 'bun:test'
import {
  alignElements,
  createDocument,
  createElement,
  duplicateElements,
  type ElementOf,
  elementTypes,
  getBounds,
  getCanvasSize,
  getElement,
  getPrintRotation,
  hitTest,
  type LabelDocument,
  type LabelElement,
  labelDocumentSchema,
  labelSizePresets,
  moveElements,
  moveElementToIndex,
  patchElements,
  placeInCenter,
  removeElements,
  reorderElements,
  resizeElement,
  resizeToPoint,
  rotateElementsBy,
  rotationToPoint,
  setLabel,
  setOrientation,
  snapMove,
  snapPoint,
} from '.'

const box = (id: string, x: number, y: number, width = 10, height = 5): LabelElement =>
  createElement('shape', { id, x, y, width, height })
const doc = (...elements: LabelElement[]): LabelDocument =>
  createDocument({ shape: 'rect', width: 50, height: 30 }, elements)
const ids = (document: LabelDocument) => document.elements.map((element) => element.id).join('')
const find = (document: LabelDocument, id: string): LabelElement => {
  const element = getElement(document, id)
  if (!element) throw new Error(`No element ${id}`)
  return element
}

describe('factories', () => {
  test('default elements and all presets are valid documents', () => {
    const elements = elementTypes.map((type) => createElement(type))
    for (const preset of labelSizePresets) {
      const document = createDocument(preset, elements)
      expect(labelDocumentSchema.parse(document)).toEqual(document)
    }
    expect(new Set(labelSizePresets.map((preset) => preset.id)).size).toBe(labelSizePresets.length)
  })

  test('placeInCenter shrinks what is too large', () => {
    const { label } = createDocument({ shape: 'tape', width: 40, height: 12 })
    const qr = placeInCenter(label, createElement('qr'))
    expect(qr).toMatchObject({ width: 10, height: 10, x: 15, y: 1 })
  })
})

describe('orientation', () => {
  test('changes the canvas, not the media', () => {
    const portrait = setOrientation(doc(), 'portrait')
    expect(portrait.label).toMatchObject({ width: 50, height: 30 })
    expect(getCanvasSize(portrait.label)).toEqual({ width: 30, height: 50 })
    expect(getPrintRotation(portrait.label)).toBe(270)
    expect(getPrintRotation(doc().label)).toBe(0)
  })

  test('upright media start in portrait and need no turning', () => {
    const { label } = createDocument({ shape: 'rect', width: 40, height: 60 })
    expect(label.orientation).toBe('portrait')
    expect(getCanvasSize(label)).toEqual({ width: 40, height: 60 })
    expect(getPrintRotation(label)).toBe(0)
  })

  test('tapes feed lengthwise, unless the driver already turns them', () => {
    const { label } = createDocument({ shape: 'tape', width: 40, height: 12 })
    expect(getPrintRotation(label, 0)).toBe(90)
    expect(getPrintRotation(label, 90)).toBe(0)
  })

  test('the axis of a tape does not depend on how long it is', () => {
    for (const width of [12, 24, 40]) {
      const { label } = createDocument({ shape: 'tape', width, height: 24 })
      const portrait = { ...label, orientation: 'portrait' as const }
      expect(getCanvasSize(portrait)).toEqual({ width: 24, height: width })
      expect(getPrintRotation(portrait)).toBe(0)
      expect(getPrintRotation({ ...label, orientation: 'landscape' })).toBe(90)
    }
  })
})

describe('editing', () => {
  test('does not modify its input', () => {
    const document = doc(box('a', 0, 0), box('b', 5, 5))
    const before = structuredClone(document)
    moveElements(document, 'a', 3, 3)
    reorderElements(document, 'a', 'front')
    removeElements(document, 'a')
    patchElements(document, 'a', { fill: 'black' })
    setLabel(document, { width: 20 }, { scaleContent: true })
    expect(document).toEqual(before)
  })

  test('patches only properties the element has', () => {
    const document = doc(box('a', 0, 0), createElement('text', { id: 't' }))
    const next = patchElements(document, ['a', 't'], { fontSize: 20, hidden: true })
    expect(find(next, 't')).toMatchObject({ fontSize: 20, hidden: true })
    expect(find(next, 'a')).toMatchObject({ hidden: true })
    expect(find(next, 'a')).not.toHaveProperty('fontSize')
  })

  test('reorders', () => {
    const document = doc(...['a', 'b', 'c', 'd'].map((id) => box(id, 0, 0)))
    expect(ids(reorderElements(document, 'b', 'forward'))).toBe('acbd')
    expect(ids(reorderElements(document, 'b', 'backward'))).toBe('bacd')
    expect(ids(reorderElements(document, ['a', 'c'], 'front'))).toBe('bdac')
    expect(ids(reorderElements(document, ['b', 'd'], 'back'))).toBe('bdac')
    expect(ids(reorderElements(document, ['a', 'b'], 'forward'))).toBe('cabd')
    expect(ids(reorderElements(document, ['c', 'd'], 'forward'))).toBe('abcd')
    expect(ids(moveElementToIndex(document, 'a', 2))).toBe('bcad')
  })

  test('duplicates on top with new ids', () => {
    const { document, newIds } = duplicateElements(doc(box('a', 1, 1), box('b', 0, 0)), 'a')
    expect(document.elements).toHaveLength(3)
    expect(document.elements[2]).toMatchObject({ id: newIds[0] ?? '', x: 3, y: 3 })
  })

  test('keeps moved elements within reach and leaves locked ones alone', () => {
    const document = doc(box('a', 0, 0), createElement('qr', { id: 'q', locked: true }))
    expect(find(moveElements(document, 'a', 500, -500), 'a')).toMatchObject({ x: 48, y: -3 })
    expect(find(moveElements(document, ['a', 'q'], 2, 2), 'q')).toMatchObject({ x: 0, y: 0 })
  })

  test('aligns the bounding box to the safe area', () => {
    let document = rotateElementsBy(doc(box('a', 7, 7)), 'a', 90)
    document = alignElements(alignElements(document, 'a', 'left'), 'a', 'bottom')
    expect(getBounds(find(document, 'a'))).toEqual({ x: 2, y: 18, width: 5, height: 10 })
    document = alignElements(alignElements(document, 'a', 'center'), 'a', 'middle')
    expect(getBounds(find(document, 'a'))).toEqual({ x: 22.5, y: 10, width: 5, height: 10 })
  })

  test('resizing text by hand turns wrapping on', () => {
    const document = doc(createElement('text', { id: 't', width: 10, height: 5 }))
    const text = find(resizeElement(document, 't', 'e', { x: 20, y: 0 }), 't')
    expect(text).toMatchObject({ width: 20, height: 5, fit: 'wrap' })
  })

  test('fits the content to another size', () => {
    const text = createElement('text', {
      id: 't',
      x: 20,
      y: 10,
      width: 10,
      height: 10,
      fontSize: 10,
    })
    const next = setLabel(doc(text), { width: 25, height: 15 }, { scaleContent: true })
    expect(find(next, 't')).toMatchObject({ x: 10, y: 5, width: 5, height: 5, fontSize: 5 })
  })
})

describe('geometry', () => {
  test('resizing a rotated box keeps the opposite corner in place', () => {
    const rotated = { x: 10, y: 10, width: 10, height: 4, rotation: 90 }
    // On screen: x 13..17, y 7..17. Its local top left corner is at (17, 7).
    const result = resizeToPoint(rotated, 'se', { x: 9, y: 27 })
    expect(getBounds({ ...result, rotation: 90 })).toEqual({ x: 9, y: 7, width: 8, height: 20 })
  })

  test('keeps the aspect ratio', () => {
    const result = resizeToPoint(
      { x: 0, y: 0, width: 10, height: 5, rotation: 0 },
      'se',
      {
        x: 20,
        y: 6,
      },
      { keepAspect: true },
    )
    expect(result).toEqual({ x: 0, y: 0, width: 20, height: 10 })
  })

  test('hit testing respects rotation, order, visibility and locks', () => {
    const elements = [
      box('a', 10, 10, 20, 2),
      createElement('shape', { id: 'b', x: 10, y: 10, width: 20, height: 2, rotation: 90 }),
    ]
    expect(hitTest(elements, { x: 20, y: 11 })?.id).toBe('b')
    expect(hitTest(elements, { x: 12, y: 11 })?.id).toBe('a')
    expect(hitTest(elements, { x: 20, y: 3 })?.id).toBe('b')
    expect(hitTest(elements, { x: 12, y: 5 })).toBeNull()
    const locked = elements.map((element) => ({ ...element, locked: true }))
    expect(hitTest(locked, { x: 20, y: 11 })).toBeNull()
    expect(hitTest(locked, { x: 20, y: 11 }, { includeLocked: true })?.id).toBe('b')
  })

  test('rotation follows the pointer', () => {
    const element = { x: 0, y: 0, width: 10, height: 10, rotation: 0 }
    expect(rotationToPoint(element, { x: 5, y: -20 })).toBe(0)
    expect(rotationToPoint(element, { x: 50, y: 5 })).toBe(90)
    expect(rotationToPoint(element, { x: 50, y: 9 }, 15)).toBe(90)
  })
})

describe('snapping', () => {
  const options = { threshold: 0.5 }

  test('prefers the closest line and reports guides', () => {
    const document = doc(box('a', 5, 12), box('b', 30, 20))
    expect(snapMove(document, ['a'], -2.8, 7.6, options)).toEqual({
      dx: -3,
      dy: 8,
      guides: [
        { axis: 'x', position: 2, source: 'margin' },
        { axis: 'y', position: 20, source: 'element' },
      ],
    })
  })

  test('uses the grid only when nothing else is near', () => {
    const document = doc(box('a', 10, 10, 3, 3))
    const result = snapMove(document, ['a'], 0.9, 0.9, { threshold: 0.5, grid: 1 })
    expect(result).toMatchObject({ dx: 1, dy: 1 })
    expect(result.guides.map((guide) => guide.source)).toEqual(['grid', 'grid'])
  })

  test('snaps points', () => {
    expect(snapPoint(doc(), [], { x: 24.8, y: 10 }, options)).toMatchObject({ x: 25, y: 10 })
  })
})

test('element types are inferred', () => {
  const qr: ElementOf<'qr'> = createElement('qr', { value: 'x' })
  expect(qr.value).toBe('x')
})
