import type { Database } from 'bun:sqlite'
import { StartupError } from '../startup-error'

export interface EmbeddedMigration {
  tag: string
  /** `when` from the drizzle-kit journal; used to order and identify migrations. */
  createdAt: number
  hash: string
  statements: readonly string[]
}

const day = (time: number) => new Date(time).toISOString().slice(0, 10)

/**
 * Refuses a database that a newer version has migrated; what this version reads and writes may no
 * longer fit it. Only reads. The bookkeeping table has hashes of the SQL and times, but no names.
 * @throws {StartupError}
 */
export function assertMigrationsKnown(
  sqlite: Database,
  migrations: readonly EmbeddedMigration[],
): void {
  const table = sqlite
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get()
  if (!table) return
  const known = new Set(migrations.map((migration) => migration.hash))
  const unknown = sqlite
    .query<{ hash: string; createdAt: number }, []>(
      'SELECT hash, created_at AS createdAt FROM __drizzle_migrations ORDER BY created_at',
    )
    .all()
    .filter((row) => !known.has(row.hash))
  const newest = unknown.at(-1)
  if (!newest) return
  const newestKnown = migrations.at(-1)
  throw new StartupError(
    [
      `The database ${sqlite.filename} was used with a newer version of Metka, which is required to open it.`,
      `Its newest migration is ${newest.hash.slice(0, 12)} of ${day(newest.createdAt)}; ` +
        `this version knows migrations up to ${newestKnown ? `${newestKnown.tag} of ${day(newestKnown.createdAt)}` : 'none'}.`,
      'Start the newer version again, or restore a copy of the data directory from before the upgrade. Nothing has been changed.',
    ].join('\n'),
  )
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
