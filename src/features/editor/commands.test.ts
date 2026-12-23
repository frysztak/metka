import { afterEach, expect, test } from 'bun:test'
import { toast } from 'sonner'
import { createDocument, createElement, type LabelElement, LIMITS } from '@/lib/label'
import { m } from '@/paraglide/messages'
import { duplicateSelected } from './commands'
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
