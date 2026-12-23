import { initTRPC } from '@trpc/server'
import type { Db } from '@/server/db/client'

export interface TRPCContext {
  db: Db
}

const t = initTRPC.context<TRPCContext>().create()

export const router = t.router
export const publicProcedure = t.procedure
export const createCallerFactory = t.createCallerFactory
