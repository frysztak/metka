import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import type { Db } from '@/server/db/client'
import { noteWriteFailure } from '@/server/db/writable'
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
      onError: ({ path, error, ctx }) => {
        if (error.code !== 'INTERNAL_SERVER_ERROR') return
        console.error(`[trpc] ${path ?? '?'}`, error)
        if (ctx) noteWriteFailure(ctx.db.$client, error)
      },
    })
