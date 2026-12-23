import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import type { Db } from '@/server/db/client'
import { appRouter } from './router'

export const createTrpcHandler =
  (getDb: () => Db) =>
  (request: Request): Promise<Response> =>
    fetchRequestHandler({
      endpoint: '/api/trpc',
      req: request,
      router: appRouter,
      createContext: () => ({ db: getDb() }),
      // The client only learns that something went wrong, see init.ts.
      onError: ({ path, error }) => {
        if (error.code === 'INTERNAL_SERVER_ERROR') console.error(`[trpc] ${path ?? '?'}`, error)
      },
    })
