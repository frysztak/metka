import { Database } from 'bun:sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { applyMigrations } from './migrate'
import { migrations } from './migrations.gen'
import * as schema from './schema'

/** Opens a database, applies pending migrations and enables foreign keys. Use ':memory:' in tests. */
export function openDatabase(filename: string) {
  const sqlite = new Database(filename, { create: true, strict: true })
  sqlite.run('PRAGMA journal_mode = WAL')
  sqlite.run('PRAGMA synchronous = NORMAL')
  sqlite.run('PRAGMA busy_timeout = 5000')
  // Off while migrating, see applyMigrations.
  sqlite.run('PRAGMA foreign_keys = OFF')
  const applied = applyMigrations(sqlite, migrations)
  sqlite.run('PRAGMA foreign_keys = ON')
  return { db: drizzle(sqlite, { schema }), sqlite, applied }
}

export type Db = ReturnType<typeof openDatabase>['db']

let instance: ReturnType<typeof openDatabase> | undefined

/** Lazily opens the app database, so importing this module (e.g. while prerendering) has no effects. */
export function getDb(): Db {
  if (!instance) {
    const dataDir = resolve(process.env.METKA_DATA_DIR ?? './data')
    mkdirSync(dataDir, { recursive: true })
    const filename = join(dataDir, 'metka.db')
    instance = openDatabase(filename)
    const { applied } = instance
    console.log(
      `[db] ${filename}: ${applied.length > 0 ? `applied ${applied.join(', ')}` : 'schema up to date'}`,
    )
  }
  return instance.db
}

export function closeDb(): void {
  instance?.sqlite.close()
  instance = undefined
}
