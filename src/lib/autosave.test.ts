import { expect, test } from 'bun:test'
import { Autosave, type SaveResult } from './autosave'

const saved = (revision: number): SaveResult<string> => ({ status: 'saved', revision })

test('saves only the latest change after a pause', async () => {
  const calls: unknown[] = []
  const autosave = new Autosave<string>({
    revision: 1,
    delayMs: 5,
    save: async (document, base) => {
      calls.push([document, base])
      return saved(base + 1)
    },
  })
  autosave.schedule('a')
  autosave.schedule('b')
  expect(autosave.getState().status).toBe('saving')
  await Bun.sleep(20)
  expect(calls).toEqual([['b', 1]])
  expect(autosave.getState().status).toBe('saved')
})

test('changes made while saving go out next, with the new revision', async () => {
  const calls: unknown[] = []
  const autosave: Autosave<string> = new Autosave<string>({
    revision: 1,
    save: async (document, base) => {
      calls.push([document, base])
      if (document === 'a') autosave.schedule('b')
      return saved(base + 1)
    },
  })
  autosave.schedule('a')
  await autosave.flush()
  expect(calls).toEqual([
    ['a', 1],
    ['b', 2],
  ])
})

test('keeps failed changes for the next attempt', async () => {
  let isOnline = false
  const calls: string[] = []
  const autosave = new Autosave<string>({
    revision: 1,
    save: async (document, base) => {
      if (!isOnline) throw new Error('offline')
      calls.push(document)
      return saved(base + 1)
    },
  })
  autosave.schedule('a')
  await autosave.flush()
  expect(autosave.getState().status).toBe('error')
  isOnline = true
  await autosave.retry()
  expect(calls).toEqual(['a'])
  expect(autosave.getState().status).toBe('saved')
})

test('conflicts stop saving until resolved', async () => {
  let server = { revision: 5, document: 'theirs' }
  const autosave = new Autosave<string>({
    revision: 1,
    save: async (document, base) => {
      if (base !== server.revision) return { status: 'conflict', current: server }
      server = { revision: base + 1, document }
      return saved(server.revision)
    },
  })
  autosave.schedule('mine')
  await autosave.flush()
  expect(autosave.getState().status).toBe('conflict')
  autosave.schedule('mine 2')
  await autosave.flush()
  expect(server.document).toBe('theirs')
  await autosave.overwrite()
  expect(server).toEqual({ revision: 6, document: 'mine 2' })
  expect(autosave.getState().status).toBe('saved')

  server = { revision: 9, document: 'theirs again' }
  autosave.schedule('mine 3')
  await autosave.flush()
  expect(autosave.acceptCurrent()).toBe('theirs again')
  autosave.schedule('mine 4')
  await autosave.flush()
  expect(server).toEqual({ revision: 10, document: 'mine 4' })
})

test('a save whose answer got lost is not a conflict', async () => {
  let server = { revision: 1, document: 'start' }
  let isAnswerLost = true
  const autosave = new Autosave<string>({
    revision: 1,
    save: async (document, base) => {
      if (base !== server.revision) return { status: 'conflict', current: server }
      server = { revision: base + 1, document }
      if (isAnswerLost) throw new Error('connection reset')
      return saved(server.revision)
    },
  })
  autosave.schedule('a')
  await autosave.flush()
  expect(autosave.getState().status).toBe('error')
  // The same again, and with something typed in the meantime.
  isAnswerLost = false
  await autosave.retry()
  expect(autosave.getState().status).toBe('saved')
  expect(server).toEqual({ revision: 2, document: 'a' })

  isAnswerLost = true
  autosave.schedule('b')
  await autosave.flush()
  isAnswerLost = false
  autosave.schedule('c')
  await autosave.flush()
  expect(autosave.getState().status).toBe('saved')
  expect(server).toEqual({ revision: 4, document: 'c' })
})

test('changes by others after a failed save are still a conflict', async () => {
  let isOnline = false
  const autosave = new Autosave<string>({
    revision: 1,
    save: async () => {
      if (!isOnline) throw new Error('offline')
      return { status: 'conflict', current: { revision: 2, document: 'theirs' } }
    },
  })
  autosave.schedule('mine')
  await autosave.flush()
  isOnline = true
  await autosave.retry()
  expect(autosave.getState().status).toBe('conflict')
})

test('discarded changes are never sent', async () => {
  const calls: string[] = []
  let fail: (() => void) | undefined
  const autosave = new Autosave<string>({
    revision: 1,
    delayMs: 1,
    save: (document) => {
      calls.push(document)
      return new Promise((_resolve, reject) => {
        fail = () => reject(new Error('offline'))
      })
    },
  })
  autosave.schedule('a')
  autosave.discard()
  expect(autosave.getState().status).toBe('saved')
  await autosave.flush()
  await Bun.sleep(5)
  expect(calls).toEqual([])

  // Also if an attempt fails after they were discarded.
  autosave.schedule('b')
  const saving = autosave.flush()
  autosave.discard()
  fail?.()
  await saving
  await autosave.flush()
  expect(calls).toEqual(['b'])
  expect(autosave.getState().status).toBe('saved')
})
