import { toast } from 'sonner'
import { m } from '@/paraglide/messages'
import { queryClient } from './trpc'

/** Registers the service worker emitted by `scripts/build.ts`. There is none in development. */
export async function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  let hadController = navigator.serviceWorker.controller !== null
  let reloadRequested = false

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadRequested) {
      location.reload()
    } else if (hadController) {
      // Another tab accepted the update. Do not reload this one, it may hold unsaved work.
      offerReload(() => location.reload())
    } else {
      // First visit: repeat the queries that ran before the worker took over, so it caches them.
      hadController = true
      void queryClient.refetchQueries({ type: 'active' })
    }
  })

  const registration = await navigator.serviceWorker.register('/sw.js')

  const offerUpdate = (worker: ServiceWorker) =>
    offerReload(() => {
      reloadRequested = true
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- not a window
      worker.postMessage({ type: 'SKIP_WAITING' })
    })

  if (registration.waiting && hadController) offerUpdate(registration.waiting)
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker)
    })
  })
}

function offerReload(onAccept: () => void) {
  toast(m.update_available(), {
    id: 'app-update',
    duration: Infinity,
    action: { label: m.action_reload(), onClick: onAccept },
  })
}
