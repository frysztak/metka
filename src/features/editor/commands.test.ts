import { afterEach, expect, test } from 'bun:test'
import { toast } from 'sonner'
import {
  createDocument,
  createElement,
  getBounds,
  getCenter,
  getElement,
  type LabelElement,
  LIMITS,
} from '@/lib/label'
import { m } from '@/paraglide/messages'
import { addElementOfType, duplicateSelected, setVisibleRect } from './commands'
import { EditorStore } from './model/store'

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
