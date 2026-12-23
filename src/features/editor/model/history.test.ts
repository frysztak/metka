import { describe, expect, test } from 'bun:test'
import {
  createDocument,
  createElement,
  type LabelDocument,
  patchElements,
  setLabel,
} from '@/lib/label'
import {
  amend,
  commit,
  createHistory,
  type History,
  isSameDocument,
  MAX_STEPS,
  redo,
  seal,
  select,
  undo,
} from './history'

const start = createDocument({ shape: 'rect', width: 50, height: 30 }, [
  createElement('text', { id: 'a', content: '' }),
  createElement('qr', { id: 'b' }),
])
const edit = (history: History, document: LabelDocument, key?: string, now = 0) =>
  commit(history, { document, selection: history.present.selection }, { key, now })
const type = (history: History, content: string, now: number, id = 'a') =>
  edit(history, patchElements(history.present.document, id, { content }), `content:${id}`, now)

describe('history', () => {
  test('undoes and redoes a long sequence exactly, label size included', () => {
    let history = createHistory(start)
    const states = [start]
    for (let step = 0; step < 40; step++) {
      const { document } = history.present
      const next =
        step % 3 === 0
          ? setLabel(document, { width: 40 + step }, { scaleContent: true })
          : patchElements(document, 'b', { x: step + 1 })
      history = edit(history, next)
      states.push(next)
    }
    for (const state of states.toReversed().slice(1)) {
      history = undo(history)
      expect(history.present.document).toEqual(state)
    }
    expect(history.past).toHaveLength(0)
    expect(undo(history)).toBe(history)
    for (const state of states.slice(1)) {
      history = redo(history)
      expect(history.present.document).toEqual(state)
    }
    expect(redo(history)).toBe(history)
  })

  test('joins typing in one field until a pause, another field or a seal', () => {
    let history = createHistory(start)
    history = type(history, 'R', 0)
    history = type(history, 'Ri', 300)
    history = type(history, 'Ric', 1200)
    expect(history.past).toHaveLength(1)
    history = type(history, 'Rice', 2300)
    expect(history.past).toHaveLength(2)
    history = seal(history)
    history = type(history, 'Rice!', 2400)
    expect(history.past).toHaveLength(3)
    history = edit(history, patchElements(history.present.document, 'b', { x: 9 }), 'x:b', 2450)
    expect(history.past).toHaveLength(4)
    history = undo(undo(undo(undo(history))))
    expect(history.present.document).toBe(start)
  })

  test('does not join an edit to one that was undone and redone', () => {
    let history = type(createHistory(start), 'a', 0)
    history = type(redo(undo(history)), 'ab', 10)
    expect(history.past).toHaveLength(2)
  })

  test('a new edit drops what could be redone, an ineffective one does not', () => {
    let history = undo(type(createHistory(start), 'a', 0))
    history = edit(history, patchElements(start, 'a', { content: '' }))
    expect(history.future).toHaveLength(1)
    expect(history.past).toHaveLength(0)
    history = type(history, 'b', 0)
    expect(history.future).toHaveLength(0)
  })

  test('restores the selection that belonged to each state', () => {
    let history = select(createHistory(start), ['b'])
    const without = { ...start, elements: start.elements.slice(0, 1) }
    history = commit(history, { document: without, selection: [] }, { now: 0 })
    expect(undo(history).present.selection).toEqual(['b'])
    expect(redo(undo(history)).present.selection).toEqual([])
  })

  test('amending keeps both directions', () => {
    let history = undo(type(createHistory(start), 'a', 0))
    const amended = patchElements(start, 'a', { width: 33 })
    history = amend(history, amended)
    expect(history.present.document).toBe(amended)
    expect(history.future).toHaveLength(1)
  })

  test('forgets the oldest steps', () => {
    let history = createHistory(start)
    for (let x = 1; x <= MAX_STEPS + 5; x++)
      history = edit(history, patchElements(start, 'b', { x }))
    expect(history.past).toHaveLength(MAX_STEPS)
  })

  test('compares documents by value', () => {
    expect(isSameDocument(start, structuredClone(start))).toBe(true)
    expect(isSameDocument(start, patchElements(start, 'a', { hidden: true }))).toBe(false)
    expect(isSameDocument(start, { ...start, elements: start.elements.toReversed() })).toBe(false)
  })
})
