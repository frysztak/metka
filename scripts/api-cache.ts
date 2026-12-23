/** The service worker's cache of API answers, which are shown while the server is out of reach. */
import { SCHEMA_VERSION } from '../src/lib/label/schema'

/**
 * Increase it when an answer of a tRPC query changes in a way that older ones no longer fit the
 * client, for example when a property is added that the client relies on. Label documents have their
 * own version, which counts too.
 */
const API_CACHE_VERSION = 2

const CACHE_PREFIX = 'metka-trpc'

export const apiCacheName = `${CACHE_PREFIX}-${API_CACHE_VERSION}.${SCHEMA_VERSION}`

/**
 * Script for the service worker. Workbox cleans up only its own precache, so this deletes the API
 * caches of other versions when a new worker takes over. Until then the old client still uses them.
 */
export function renderApiCacheCleanup(name: string = apiCacheName): string {
  return `self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(${JSON.stringify(CACHE_PREFIX)}) && name !== ${JSON.stringify(name)})
          .map((name) => caches.delete(name)),
      ),
    ),
  )
})
`
}
