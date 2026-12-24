import { afterEach, expect, test } from 'bun:test'
import { toast } from 'sonner'
import {
  createDocument,
  createElement,
  getBounds,
  getCanvasSize,
  getCenter,
  getElement,
  type LabelElement,
  LIMITS,
} from '@/lib/label'
import { clampElement } from '@/lib/label/limits'
import { m } from '@/paraglide/messages'
import {
  addElementOfType,
  duplicateSelected,
  getVisibleRange,
  patchText,
  previewText,
  setVisibleRect,
} from './commands'
import { EditorStore, getShownDocument } from './model/store'

const open = (elements: LabelElement[]) =>
  new EditorStore({
    document: createDocument({ shape: 'rect', width: 50, height: 30 }, elements),
    onChange: () => undefined,
    reflow: (document) => document,
    load: () => null,
  })
const getToasts = () => toast.getToasts().map((item) => 'title' in item && item.title)

afterEach(() => {
  toast.dismiss()
})

test('duplicating stops before the label is too large to be saved, and says so', () => {
  const src = `data:image/png;base64,${'A'.repeat(LIMITS.imageDataUrlLength - 100)}`
  const store = open([createElement('image', { id: 'a', src })])
  store.select(['a'])
  for (let i = 0; i < 4; i++) duplicateSelected(store)
  expect(store.document.elements).toHaveLength(3)
  expect(JSON.stringify(store.document).length).toBeLessThan(LIMITS.documentLength)
  expect(getToasts()).toContain(m.editor_limit_size())
})

test('duplicating on a full label says why nothing happens', () => {
  const elements = Array.from({ length: LIMITS.elements }, () => createElement('line'))
  const store = open(elements)
  store.select([elements[0]?.id ?? ''])
  duplicateSelected(store)
  expect(store.document.elements).toHaveLength(LIMITS.elements)
  expect(getToasts()).toContain(m.editor_limit_elements({ count: LIMITS.elements }))
})

test('new elements never lie exactly on another one, whatever its type', () => {
  const store = open([])
  for (const type of ['barcode', 'qr', 'shape', 'line', 'shape', 'qr'] as const) {
    addElementOfType(store, type)
  }
  const centers = store.document.elements.map((element) => {
    const { x, y } = getCenter(element)
    return `${x.toFixed(1)}/${y.toFixed(1)}`
  })
  expect(new Set(centers).size).toBe(centers.length)
})

test('something can be put in the middle of a frame', () => {
  const frame = createElement('shape', { x: 0, y: 0, width: 50, height: 30 })
  const store = open([frame])
  addElementOfType(store, 'qr')
  expect(getCenter(store.document.elements[1] ?? frame)).toEqual({ x: 25, y: 15 })
})

test('the position of a rotated element is the edge that is seen', () => {
  const store = open([
    createElement('shape', { id: 'a', x: 10, y: 10, width: 20, height: 10, rotation: 90 }),
  ])
  const bounds = () => {
    const element = getElement(store.document, 'a')
    return element && getBounds(element)
  }
  setVisibleRect(store, 'a', { x: 2 })
  expect(bounds()).toMatchObject({ x: 2, y: 5 })
  setVisibleRect(store, 'a', { height: 6 })
  expect(bounds()).toMatchObject({ x: 2, y: 5, width: 6, height: 20 })
  expect(getElement(store.document, 'a')).toMatchObject({ width: 20, height: 6 })
})

test('on the smallest labels new elements stay on the label and apart from each other', () => {
  const sizes = [
    { shape: 'rect', width: 40, height: 12 },
    { shape: 'rect', width: 20, height: 10 },
    { shape: 'tape', width: 40, height: 12, autoLength: false },
  ] as const
  for (const size of sizes) {
    const store = new EditorStore({
      document: createDocument(size, []),
      onChange: () => undefined,
      reflow: (document) => document,
      load: () => null,
    })
    for (let i = 0; i < 8; i++) addElementOfType(store, i % 2 ? 'qr' : 'shape')
    const { elements, label } = store.document
    const canvas = getCanvasSize(label)
    const places = elements.map(({ x, y }) => `${x} ${y}`)
    expect(new Set(places).size).toBe(8)
    for (const { x, y, width, height } of elements) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0)
      expect(x + width).toBeLessThanOrEqual(canvas.width)
      expect(y + height).toBeLessThanOrEqual(canvas.height)
    }
  }
})

test('the ends of the range of a rotated element can be reached and read back', () => {
  for (const rotation of [0, 37, 90, 180, 270]) {
    const element = createElement('shape', { x: 10, y: 10, width: 300, height: 10, rotation })
    const store = open([element])
    for (const axis of ['x', 'y'] as const) {
      const { min, max } = getVisibleRange(element, axis)
      for (const value of [min, max, 3.456]) {
        setVisibleRect(store, element.id, { [axis]: value })
        const changed = getElement(store.document, element.id)
        expect(changed && clampElement(changed)).toBe(changed)
        expect(changed && getBounds(changed)[axis]).toBeCloseTo(value, 2)
      }
    }
  }
})

test('pointing at a font size shows it, only choosing it is a step', () => {
  const store = open([createElement('text', { id: 'a', fontSize: 12 })])
  const sizes = () =>
    [store.document, getShownDocument(store.getState())].map((document) => {
      const element = getElement(document, 'a')
      return element?.type === 'text' ? element.fontSize : null
    })
  previewText(store, ['a'], { fontSize: 20 })
  previewText(store, ['a'], { fontSize: 24 })
  expect(sizes()).toEqual([12, 24])
  previewText(store, ['a'], null)
  expect(sizes()).toEqual([12, 12])
  expect(store.getState().history.past).toHaveLength(0)

  previewText(store, ['a'], { fontSize: 24 })
  patchText(store, ['a'], { fontSize: 24 })
  previewText(store, ['a'], null)
  expect(sizes()).toEqual([24, 24])
  expect(store.getState().history.past).toHaveLength(1)
})
