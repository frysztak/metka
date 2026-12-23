import { createRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { NotFound } from '@/components/layout/not-found'
import { PageMessage } from '@/components/layout/page-message'
import { Button } from '@/components/ui/button'
import { m } from '@/paraglide/messages'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    // React Query owns caching.
    defaultPreloadStaleTime: 0,
    // Unknown addresses have a route of their own, `_app/$`.
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: ErrorMessage,
  })
}

function ErrorMessage({ error, reset }: ErrorComponentProps) {
  return (
    <PageMessage
      title={m.error_generic_title()}
      body={error instanceof Error ? error.message : String(error)}
    >
      <Button variant="outline" onClick={reset}>
        {m.action_retry()}
      </Button>
    </PageMessage>
  )
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
