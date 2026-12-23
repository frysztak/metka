import { expect, test } from 'bun:test'
import { SCHEMA_VERSION } from '../src/lib/label/schema'
import { apiCacheName, renderApiCacheCleanup } from './api-cache'

test('the cache belongs to one version of the API and of label documents', () => {
  expect(apiCacheName).toMatch(/^metka-trpc-\d+\.\d+$/)
  expect(apiCacheName.endsWith(`.${SCHEMA_VERSION}`)).toBe(true)
})

test('a new service worker deletes the API caches of other versions', async () => {
  const names = new Set(['metka-trpc', 'metka-trpc-1.1', 'metka-trpc-2.1', 'workbox-precache-v2'])
  const caches = {
    keys: () => Promise.resolve([...names]),
    delete: (name: string) => Promise.resolve(names.delete(name)),
  }
  let done: Promise<unknown> = Promise.resolve()
  const self = {
    addEventListener: (
      _type: 'activate',
      listener: (event: { waitUntil: (promise: Promise<unknown>) => void }) => void,
    ) => listener({ waitUntil: (promise) => (done = promise) }),
  }
  // oxlint-disable-next-line no-implied-eval, no-new-func -- it is a script for another context
  new Function('self', 'caches', renderApiCacheCleanup('metka-trpc-2.1'))(self, caches)
  await done
  expect([...names]).toEqual(['metka-trpc-2.1', 'workbox-precache-v2'])
})
