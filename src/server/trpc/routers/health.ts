import { TRPCError } from '@trpc/server'
import { sql } from 'drizzle-orm'
import { hasWriteFailed } from '@/server/db/writable'
import { publicProcedure } from '../init'

/**
 * Reads the database so a broken data directory is reported as unhealthy. Never cached offline.
 *
 * Writing is tried only after a request has failed to write, until it works again. Every open tab and
 * Docker ask every 30 seconds; writing each time would wear flash storage and keep disks spinning.
 */
export const health = publicProcedure.query(({ ctx }) => {
  if (hasWriteFailed(ctx.db.$client)) {
    throw new TRPCError({
      code: 'SERVICE_UNAVAILABLE',
      message: 'The database cannot be written. Check the disk and the permissions.',
    })
  }
  // Raw queries return rows as tuples.
  const [sqlite, migrations] = ctx.db.get<[string, number]>(
    sql`SELECT sqlite_version(), (SELECT COUNT(*) FROM __drizzle_migrations)`,
  )
  return { status: 'ok' as const, sqlite, migrations }
})
