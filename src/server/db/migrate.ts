import type { Database } from 'bun:sqlite'

export interface EmbeddedMigration {
  tag: string
  /** `when` from the drizzle-kit journal; used to order and identify migrations. */
  createdAt: number
  hash: string
  statements: readonly string[]
}

/**
 * Applies pending migrations in one transaction. Drizzle's own migrator reads SQL files from disk,
 * which do not exist next to the compiled binary, so the SQL is embedded (see
 * `scripts/embed-migrations.ts`). The bookkeeping table has the same layout as Drizzle's.
 *
 * Must run while `foreign_keys` is OFF: drizzle-kit rebuilds tables with DROP TABLE, which would
 * otherwise cascade-delete child rows. The pragma cannot be changed inside a transaction.
 */
export function applyMigrations(
  sqlite: Database,
  migrations: readonly EmbeddedMigration[],
): string[] {
  sqlite.run(
    'CREATE TABLE IF NOT EXISTS __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric)',
  )
  const applied: string[] = []

  sqlite
    .transaction(() => {
      const last = sqlite
        .query<{ createdAt: number | null }, []>(
          'SELECT MAX(created_at) AS createdAt FROM __drizzle_migrations',
        )
        .get()
      const lastCreatedAt = last?.createdAt ?? 0

      for (const migration of migrations) {
        if (migration.createdAt <= lastCreatedAt) continue
        for (const statement of migration.statements) sqlite.run(statement)
        sqlite.run('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)', [
          migration.hash,
          migration.createdAt,
        ])
        applied.push(migration.tag)
      }

      if (applied.length > 0 && sqlite.query('PRAGMA foreign_key_check').all().length > 0) {
        throw new Error(`Migrations left dangling foreign keys: ${applied.join(', ')}`)
      }
    })
    .immediate()

  return applied
}
