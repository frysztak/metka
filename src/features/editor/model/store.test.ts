import { describe, expect, test } from 'bun:test'
import {
  addElements,
  createDocument,
  createElement,
  getElement,
  type LabelDocument,
  patchElements,
  removeElements,
} from '@/lib/label'
import { reflow } from '@/lib/label/render/reflow'
import { fakeMeasurer } from '@/lib/label/testing'
import { EditorStore, type EditorStoreOptions, getShownDocument } from './store'

const start = reflow(
  createDocument({ shape: 'rect', width: 50, height: 30 }, [
    createElement('text', { id: 'text', content: 'Rice', x: 5, y: 5 }),
    createElement('shape', { id: 'shape', x: 20, y: 15, width: 10, height: 10 }),
  ]),
  fakeMeasurer,
)

function open(options: Partial<EditorStoreOptions> = {}) {
  const saved: LabelDocument[] = []
  let time = 0
  const store = new EditorStore({
    document: start,
    onChange: (document) => saved.push(document),
    reflow: (document) => reflow(document, fakeMeasurer),
    load: () => null,
    now: () => (time += 10),
    ...options,
  })
  store.setCanvasSize({ width: 800, height: 600 }, { top: 50, right: 50, bottom: 50, left: 50 })
  return { store, saved }
}
const widthOf = (document: LabelDocument, id: string) => getElement(document, id)?.width ?? 0

const moveTo = (store: EditorStore, x: number) => () => store.patch(['shape'], { x })
const shownX = (store: EditorStore) => getElement(getShownDocument(store.getState()), 'shape')?.x

describe('editor store', () => {
  test('text boxes follow what is typed, as one step that is saved', () => {
    const { store, saved } = open()
    store.patch(['text'], { content: 'Rice!' }, { join: true })
    store.patch(['text'], { content: 'Rice! Rice!' }, { join: true })
    expect(widthOf(store.document, 'text')).toBeGreaterThan(widthOf(start, 'text'))
    expect(saved).toHaveLength(2)
    store.undo()
    expect(store.document).toEqual(start)
    expect(saved.at(-1)).toEqual(start)
  })

  test('a gesture is one step and nothing before it is committed', () => {
    const { store, saved } = open()
    for (let x = 21; x < 30; x++) {
      const document = patchElements(start, 'shape', { x })
      store.showGesture({ base: start, document, guides: [], kind: 'move' })
    }
    expect(store.document).toBe(start)
    expect(getShownDocument(store.getState())).not.toBe(start)
    expect(saved).toHaveLength(0)
    store.commitGesture()
    expect(getElement(store.document, 'shape')?.x).toBe(29)
    expect(saved).toHaveLength(1)
    store.undo()
    expect(store.document).toBe(start)
  })

  test('cancelling a gesture leaves no trace', () => {
    const { store, saved } = open()
    const document = patchElements(start, 'shape', { x: 0 })
    store.showGesture({ base: start, document, guides: [], kind: 'move' })
    store.cancelGesture()
    store.commitGesture()
    expect(store.document).toBe(start)
    expect(store.getState().history.past).toHaveLength(0)
    expect(saved).toHaveLength(0)
  })

  test('a gesture never takes back what was changed during it', () => {
    const { store } = open()
    const document = patchElements(start, 'shape', { x: 0 })
    store.showGesture({ base: start, document, guides: [], kind: 'move' })
    store.edit((current) => addElements(current, createElement('qr', { id: 'qr' })))
    const edited = store.document
    store.commitGesture()
    expect(store.document).toBe(edited)
    expect(getElement(getShownDocument(store.getState()), 'qr')).toBeDefined()
  })

  describe('preview', () => {
    test('shows what an action would do without doing it', () => {
      const { store, saved } = open()
      store.preview(moveTo(store, 1))
      store.preview(moveTo(store, 2))
      expect(shownX(store)).toBe(2)
      expect(store.document).toBe(start)
      store.preview(null)
      expect(shownX(store)).toBe(20)
      expect(store.getState().history.past).toHaveLength(0)
      expect(saved).toHaveLength(0)
    })

    test('ends with an edit, another selection or undoing', () => {
      const { store } = open()
      store.preview(moveTo(store, 1))
      store.patch(['shape'], { x: 3 })
      expect(shownX(store)).toBe(3)
      expect(store.getState().history.past).toHaveLength(1)
      store.preview(moveTo(store, 1))
      store.select(['text'])
      expect(shownX(store)).toBe(3)
      store.preview(moveTo(store, 1))
      store.undo()
      expect(shownX(store)).toBe(20)
    })

    test('another size is fitted into the canvas and leaves no trace', () => {
      const { store } = open()
      store.zoomToFit()
      const before = store.getState()
      store.preview(() => store.resizeLabel({ width: 100, height: 150 }))
      expect(store.getState().view.scale).toBeLessThan(before.view.scale)
      store.preview(null)
      expect(store.getState().view).toEqual(before.view)
      expect(store.getState().resize).toBeNull()

      store.resizeLabel({ width: 25, height: 15 })
      const resized = store.document
      store.preview(() => store.setContentScaled(false))
      expect(shownX(store)).not.toBe(getElement(resized, 'shape')?.x)
      store.preview(null)
      expect(store.document).toBe(resized)
      expect(store.getState().resize?.scaled).toBe(true)
    })

    test('waits for its font, and only the last one appears', async () => {
      const loads: PromiseWithResolvers<void>[] = []
      const missing = new Set([1, 2, 3, 4])
      const { store } = open({
        load: (document) => {
          if (!missing.has(getElement(document, 'shape')?.x ?? 0)) return null
          const load = Promise.withResolvers<void>()
          loads.push(load)
          return load.promise
        },
      })
      const settle = async (index: number, loaded?: number) => {
        if (loaded !== undefined) missing.delete(loaded)
        loads[index]?.resolve()
        await Bun.sleep(0)
      }
      store.preview(moveTo(store, 1))
      store.preview(moveTo(store, 2))
      expect(shownX(store)).toBe(20)
      await settle(1, 2)
      expect(shownX(store)).toBe(2)
      await settle(0, 1)
      expect(shownX(store)).toBe(2)

      store.preview(moveTo(store, 3))
      store.preview(null)
      await settle(2, 3)
      expect(shownX(store)).toBe(20)
      // It cannot be loaded.
      store.preview(moveTo(store, 4))
      await settle(3)
      expect(shownX(store)).toBe(20)
    })
  })

  test('switching the orientation back and forth restores the content', () => {
    const { store } = open()
    store.resizeLabel({ orientation: 'portrait' })
    expect(getElement(store.document, 'shape')?.width).toBe(6)
    store.resizeLabel({ orientation: 'landscape' })
    expect(store.document).toEqual(start)
    store.undo()
    store.undo()
    expect(store.document).toBe(start)
  })

  test('content scaling can be changed after resizing the label, within the same step', () => {
    const { store, saved } = open()
    store.resizeLabel({ width: 100, height: 60 })
    expect(getElement(store.document, 'shape')?.width).toBe(20)
    store.setContentScaled(false)
    expect(getElement(store.document, 'shape')?.width).toBe(10)
    expect(store.document.label.width).toBe(100)
    expect(store.getState().history.past).toHaveLength(1)
    expect(saved.at(-1)).toEqual(store.document)
    store.patch(['shape'], { x: 1 })
    const edited = store.document
    store.setContentScaled(true)
    expect(store.document).toBe(edited)
  })

  test('selection only contains existing elements and returns with undo', () => {
    const { store } = open()
    store.select(['shape', 'text'])
    store.edit((document) => removeElements(document, 'shape'))
    expect(store.selection).toEqual(['text'])
    store.undo()
    expect(store.selection).toEqual(['shape', 'text'])
  })

  test('empty text disappears when editing ends', () => {
    const { store } = open()
    store.startEditing('shape')
    expect(store.getState().editingId).toBe(null)
    store.startEditing('text')
    store.patch(['text'], { content: ' ' }, { join: true })
    store.finishEditing()
    expect(getElement(store.document, 'text')).toBeUndefined()
    store.undo()
    store.undo()
    expect(store.document).toBe(start)
  })

  test('measures again once fonts have been loaded, without a new step', async () => {
    let isLoaded = false
    const { store, saved } = open({
      reflow: (document) =>
        reflow(
          document,
          isLoaded ? { ...fakeMeasurer, width: (text) => text.length } : fakeMeasurer,
        ),
      load: () => {
        if (isLoaded) return null
        isLoaded = true
        return Promise.resolve()
      },
    })
    store.patch(['text'], { fontWeight: 700 })
    const fallback = widthOf(store.document, 'text')
    await Promise.resolve()
    expect(widthOf(store.document, 'text')).toBeCloseTo(2 * fallback, 1)
    expect(store.getState().history.past).toHaveLength(1)
    expect(saved).toHaveLength(2)
    expect(store.getState().resourceVersion).toBe(1)
  })

  test('the view follows the label until the user zooms', () => {
    const { store } = open()
    store.resizeLabel({ width: 100, height: 60 })
    expect(store.getState().view.scale).toBe(7)
    store.zoomTo(20)
    store.resizeLabel({ width: 50, height: 30 })
    expect(store.getState().view.scale).toBe(20)
  })

  test('a document from the server can be undone and is not saved again', () => {
    const { store, saved } = open()
    store.replaceDocument(patchElements(start, 'shape', { x: 40 }))
    expect(saved).toHaveLength(0)
    store.undo()
    expect(store.document).toEqual(start)
    expect(saved).toHaveLength(1)
  })

  test('fitting to the screen lasts until the user zooms', () => {
    const { store } = open()
    const initial = store.getState().view.scale
    store.zoomToFit()
    expect(store.getState().view.scale).toBeGreaterThanOrEqual(initial)
    store.setCanvasSize({ width: 300, height: 200 }, { top: 0, right: 0, bottom: 0, left: 0 })
    const { width } = store.document.label
    expect(store.getState().view.scale * width).toBeLessThanOrEqual(300)
    store.zoomTo(20)
    store.setCanvasSize({ width: 800, height: 600 }, { top: 0, right: 0, bottom: 0, left: 0 })
    expect(store.getState().view.scale).toBe(20)
  })
})
