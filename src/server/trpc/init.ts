import { initTRPC } from '@trpc/server'
import type { Db } from '@/server/db/client'

export interface TRPCContext {
  db: Db
}

const t = initTRPC.context<TRPCContext>().create({
  // Adds stack traces to errors. By default this depends on NODE_ENV when the server runs; Vite
  // replaces this expression when it builds.
  isDev: import.meta.env.DEV === true,
  errorFormatter: ({ shape, error }) =>
    // The message of an unexpected error may contain SQL and paths. It is logged in handler.ts.
    error.code === 'INTERNAL_SERVER_ERROR' ? { ...shape, message: 'Internal server error' } : shape,
})

export const router = t.router
export const publicProcedure = t.procedure
export const createCallerFactory = t.createCallerFactory
