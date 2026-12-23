import { describe, expect, test } from 'bun:test'
import {
  addElements,
  createDocument,
  createElement,
  getBounds,
  getElement,
  type LabelDocument,
  moveElements,
  removeElements,
  setLabel,
  updateElements,
} from '@/lib/label'
import { alignToEachOther, distributeElements } from './arrange'
import {
  applyGesture,
  type Gesture,
  getHandleAt,
  getHandleCursor,
  getRotateHandlePoint,
  type Modifiers,
  rebaseGesture,
  snapAngle,
} from './gestures'

const plain: Modifiers = { shift: false, free: false }
const shift: Modifiers = { shift: true, free: false }
const free: Modifiers = { shift: false, free: true }
const snap = { threshold: 0.6 }

const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
  createElement('shape', { id: 'box', x: 10, y: 10, width: 10, height: 5 }),
  createElement('text', { id: 'text', x: 10, y: 20, width: 20, height: 4, fontSize: 10 }),
  createElement('qr', { id: 'qr', x: 30, y: 5, width: 10, height: 10 }),
  createElement('shape', { id: 'locked', x: 1, y: 1, locked: true }),
])
const box = (result: LabelDocument, id = 'box') => {
  const element = getElement(result, id)
  if (!element) throw new Error('missing')
  return element
}
const move = (ids: string[]): Gesture => ({
  kind: 'move',
  base: document,
  ids,
  start: { x: 0, y: 0 },
})

describe('moving', () => {
  test('snaps to the margin and reports the guide', () => {
    const { document: result, guides } = applyGesture(
      move(['box']),
      { x: -7.7, y: 1.8 },
      plain,
      snap,
    )
    expect(box(result)).toMatchObject({ x: 2, y: 11.8 })
    expect(guides).toEqual([{ axis: 'x', position: 2, source: 'margin' }])
  })

  test('goes anywhere without snapping, and along one axis with Shift', () => {
    expect(box(applyGesture(move(['box']), { x: -7.7, y: 1 }, free, snap).document).x).toBe(2.3)
    const { document: result, guides } = applyGesture(
      move(['box']),
      { x: -7.7, y: 2.4 },
      shift,
      snap,
    )
    expect(box(result)).toMatchObject({ x: 2, y: 10 })
    expect(guides.every((guide) => guide.axis === 'x')).toBe(true)
  })

  test('leaves locked elements of a selection where they are', () => {
    const { document: result } = applyGesture(move(['box', 'locked']), { x: 3, y: 3 }, free, snap)
    expect(box(result)).toMatchObject({ x: 13, y: 13 })
    expect(box(result, 'locked')).toMatchObject({ x: 1, y: 1 })
  })
})

const resize = (id: string, handle: 'se' | 'e', start = { x: 0, y: 0 }): Gesture => ({
  kind: 'resize',
  base: document,
  id,
  handle,
  start,
})

describe('resizing', () => {
  test('is relative to where the handle was grabbed', () => {
    const gesture = resize('box', 'se', { x: 20.4, y: 15.3 })
    const still = applyGesture(gesture, { x: 20.4, y: 15.3 }, free, snap).document
    expect(box(still)).toMatchObject({ width: 10, height: 5 })
    const larger = applyGesture(gesture, { x: 22.4, y: 16.3 }, free, snap).document
    expect(box(larger)).toMatchObject({ width: 12, height: 6 })
  })

  test('keeps proportions with Shift, and always for codes', () => {
    expect(
      box(applyGesture(resize('box', 'se'), { x: 10, y: 0 }, shift, snap).document),
    ).toMatchObject({ width: 20, height: 10 })
    expect(
      box(applyGesture(resize('qr', 'se'), { x: 5, y: 1 }, plain, snap).document, 'qr'),
    ).toMatchObject({ width: 15, height: 15 })
  })

  test('an edge only snaps on its own axis', () => {
    const { document: result, guides } = applyGesture(
      resize('box', 'e'),
      { x: 4.8, y: 0 },
      plain,
      snap,
    )
    expect(box(result)).toMatchObject({ width: 15, height: 5 })
    expect(guides).toEqual([{ axis: 'x', position: 25, source: 'center' }])
  })

  test('the corner of a text scales its font, the edge its box', () => {
    const scaled = box(
      applyGesture(resize('text', 'se'), { x: 20, y: 4 }, plain, snap).document,
      'text',
    )
    expect(scaled).toMatchObject({ width: 40, height: 8, fontSize: 20, fit: 'hug' })
    const wrapped = box(
      applyGesture(resize('text', 'e'), { x: -8, y: 0 }, free, snap).document,
      'text',
    )
    expect(wrapped).toMatchObject({ width: 12, fontSize: 10, fit: 'wrap' })
  })
})

describe('rotating', () => {
  test('follows the pointer around the centre', () => {
    const start = getRotateHandlePoint(box(document), 10)
    const gesture: Gesture = { kind: 'rotate', base: document, id: 'box', start }
    const turn = (x: number, y: number, modifiers = plain) =>
      box(applyGesture(gesture, { x, y }, modifiers, snap).document).rotation
    expect(turn(start.x, start.y)).toBe(0)
    expect(turn(25, 12.5)).toBe(90)
    expect(turn(25, 12.8)).toBe(90)
    expect(turn(25, 12.8, free)).toBe(92)
    expect(turn(25, 14.5, shift)).toBe(105)
  })

  test('snaps angles', () => {
    expect(snapAngle(358, plain)).toBe(0)
    expect(snapAngle(47, plain)).toBe(45)
    expect(snapAngle(50, plain)).toBe(50)
    expect(snapAngle(355, shift)).toBe(0)
  })
})

describe('handles', () => {
  test('are found at corners, edges and above the element', () => {
    const element = box(document)
    expect(getHandleAt(element, { x: 20.2, y: 15.2 }, 10, 8)).toBe('se')
    expect(getHandleAt(element, { x: 20.2, y: 12.5 }, 10, 8)).toBe('e')
    expect(getHandleAt(element, getRotateHandlePoint(element, 10), 10, 8)).toBe('rotate')
    expect(getHandleAt(element, { x: 15, y: 12.5 }, 10, 8)).toBe(null)
  })

  test('leave room to grab small elements with a finger', () => {
    const small = { ...box(document), width: 3, height: 3 }
    expect(getHandleAt(small, { x: 11.5, y: 11.5 }, 7, 22)).toBe(null)
    expect(getHandleAt(small, { x: 14.5, y: 14.5 }, 7, 22)).toBe('se')
  })

  test('cursors turn with the element', () => {
    expect(getHandleCursor('e', 0)).toBe('ew-resize')
    expect(getHandleCursor('e', 90)).toBe('ns-resize')
    expect(getHandleCursor('nw', 0)).toBe('nwse-resize')
    expect(getHandleCursor('nw', 315)).toBe('ew-resize')
  })
})

describe('arranging several elements', () => {
  test('aligns to the group', () => {
    const right = alignToEachOther(document, ['box', 'qr', 'locked'], 'right')
    expect(box(right).x).toBe(30)
    expect(box(right, 'locked').x).toBe(1)
  })

  test('distributes with equal gaps, also rotated elements', () => {
    const turned = updateElements(document, 'text', (element) => ({
      ...element,
      x: 14,
      rotation: 90,
    }))
    const result = distributeElements(turned, ['box', 'text', 'qr'], 'x')
    const bounds = ['box', 'text', 'qr'].map((id) => getBounds(box(result, id)))
    const [a, b, c] = bounds
    if (!a || !b || !c) throw new Error('missing')
    expect(b.x - a.x - a.width).toBeCloseTo(c.x - b.x - b.width, 2)
    expect([a.x, c.x]).toEqual([10, 30])
    expect(distributeElements(document, ['box', 'qr'], 'x')).toBe(document)
  })
})

describe('when the document changes during a gesture', () => {
  const added = addElements(document, createElement('line', { id: 'new' }))

  test('goes on with what was added elsewhere', () => {
    const gesture = rebaseGesture(move(['box']), added)
    if (!gesture) throw new Error('cancelled')
    const { document: result } = applyGesture(gesture, { x: 3, y: 0 }, free, snap)
    expect(box(result).x).toBe(13)
    expect(getElement(result, 'new')).toBeDefined()
  })

  test('ends if the element is gone, changed, or on a label of another size', () => {
    expect(rebaseGesture(move(['box']), removeElements(document, 'box'))).toBe(null)
    expect(rebaseGesture(move(['box']), moveElements(document, 'box', 1, 0))).toBe(null)
    expect(rebaseGesture(move(['box']), setLabel(document, { width: 80 }))).toBe(null)
  })
})
