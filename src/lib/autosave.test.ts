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
