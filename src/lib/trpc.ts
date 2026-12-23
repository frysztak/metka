import { QueryClient } from '@tanstack/react-query'
import { createTRPCClient, httpLink } from '@trpc/client'
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query'
import type { AppRouter } from '@/server/trpc/router'

// Module-level singletons are safe: routes only ever render in the browser (SPA mode).
export const queryClient = new QueryClient({
  defaultOptions: {
    // 'always' because `navigator.onLine` says nothing about a local server, and because paused
    // queries would never reach the service worker's offline cache.
    queries: { networkMode: 'always', staleTime: 30_000, retry: 1 },
    mutations: { networkMode: 'always' },
  },
})

export const trpcClient = createTRPCClient<AppRouter>({
  // Not httpBatchLink: the service worker caches by URL, and a batch URL depends on which queries
  // happened to run together, so offline lookups would miss.
  links: [httpLink({ url: '/api/trpc' })],
})

/** `useQuery(trpc.settings.get.queryOptions())`, `useMutation(trpc.settings.update.mutationOptions())` */
export const trpc = createTRPCOptionsProxy<AppRouter>({ client: trpcClient, queryClient })
