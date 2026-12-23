import { TRPCError } from '@trpc/server'

export const notFound = (what: string) =>
  new TRPCError({ code: 'NOT_FOUND', message: `${what} not found` })

export const conflict = (message: string) => new TRPCError({ code: 'CONFLICT', message })

/** For `returning().get()`, which is `undefined` when no row matched. */
export function orNotFound<T>(row: T | undefined, what: string): T {
  if (row === undefined) throw notFound(what)
  return row
}
