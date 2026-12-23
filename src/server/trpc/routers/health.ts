import { sql } from 'drizzle-orm'
import { publicProcedure } from '../init'

/** Reads the database so a broken data directory is reported as unhealthy. Never cached offline. */
export const health = publicProcedure.query(({ ctx }) => {
  // Raw queries return rows as tuples.
  const [sqlite, migrations] = ctx.db.get<[string, number]>(
    sql`SELECT sqlite_version(), (SELECT COUNT(*) FROM __drizzle_migrations)`,
  )
  return { status: 'ok' as const, sqlite, migrations }
})
