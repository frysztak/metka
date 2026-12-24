import { describe, expect, test } from 'bun:test'
import { type OpenSource, openLabel, resolveCopy, TimeoutError, withTimeout } from './open-label'

interface Label {
  revision: number
}
const GONE = new Error('gone')
const limits = { silentMs: 20, withCopyMs: 60, withoutCopyMs: 120 }

/** Like a request that is never answered. */
const never = <T>() => new Promise<T>(() => undefined)
const after = async <T>(ms: number, value: T): Promise<T> => {
  await Bun.sleep(ms)
  return value
}
const source = (changes: Partial<OpenSource<Label>>): OpenSource<Label> => ({
  findCopy: async () => null,
  ask: never,
  ping: never,
  isGone: (error) => error === GONE,
  ...changes,
})
const copy = (revision: number) => ({ findCopy: async () => ({ revision }) })
const open = (changes: Partial<OpenSource<Label>>) => openLabel(source(changes), limits)
const refuse = async () => {
  throw new Error('no connection')
}

describe('opening a label', () => {
  test('takes what the server has, whatever the revision of the copy', async () => {
    for (const revision of [1, 5, 9]) {
      // oxlint-disable-next-line no-await-in-loop -- one case after the other
      const loaded = await open({ ...copy(revision), ask: async () => ({ revision: 5 }) })
      expect(loaded).toEqual({ label: { revision: 5 }, isConfirmed: true })
    }
  })

  test('waits for a slow server that gives signs of life', async () => {
    const slow = { ask: () => after(40, { revision: 10 }), ping: async () => 'ok' }
    expect(await open({ ...copy(3), ...slow })).toEqual({
      label: { revision: 10 },
      isConfirmed: true,
    })
    expect((await open(slow)).isConfirmed).toBe(true)
  })

  test('takes the copy, unconfirmed, if the server cannot be reached', async () => {
    const loaded = await open({ ...copy(3), ask: refuse, ping: refuse })
    expect(loaded).toEqual({ label: { revision: 3 }, isConfirmed: false })
  })

  test('takes the copy soon if the server does not answer at all', async () => {
    const start = performance.now()
    const loaded = await open(copy(3))
    expect(loaded).toEqual({ label: { revision: 3 }, isConfirmed: false })
    expect(performance.now() - start).toBeLessThan(limits.withCopyMs)
  })

  test('takes the copy if only the label does not arrive', async () => {
    const loaded = await open({ ...copy(3), ping: async () => 'ok' })
    expect(loaded.isConfirmed).toBe(false)
  })

  test('fails in time without a copy', async () => {
    await expect(open({})).rejects.toBeInstanceOf(TimeoutError)
    await expect(open({ ping: async () => 'ok' })).rejects.toBeInstanceOf(TimeoutError)
    await expect(open({ ask: refuse })).rejects.toThrow('no connection')
  })

  test('does not open a copy of a label that is gone', async () => {
    const ask = async () => {
      throw GONE
    }
    await expect(open({ ...copy(3), ask })).rejects.toBe(GONE)
  })
})

test('a request that is given up is told so', async () => {
  let isAborted = false
  const run = (signal: AbortSignal) => {
    signal.addEventListener('abort', () => (isAborted = true))
    return never()
  }
  expect(await withTimeout(5, run).catch((error: unknown) => error)).toBeInstanceOf(TimeoutError)
  expect(isAborted).toBe(true)
  const outer = new AbortController()
  const waiting = withTimeout(1000, never, outer.signal)
  outer.abort()
  await expect(waiting).rejects.toThrow('Aborted')
})

test('what happens to an opened copy once the server answers', () => {
  const base = { openedRevision: 3, savedRevision: 3, serverRevision: 3, hasChanges: false }
  expect(resolveCopy(base)).toBe('confirmed')
  expect(resolveCopy({ ...base, hasChanges: true })).toBe('confirmed')
  expect(resolveCopy({ ...base, serverRevision: 10 })).toBe('replace')
  expect(resolveCopy({ ...base, serverRevision: 10, hasChanges: true })).toBe('conflict')
  expect(resolveCopy({ ...base, savedRevision: 4, serverRevision: 4 })).toBe('confirmed')
})
