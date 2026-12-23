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

/** The message tells the administrator what to do, so it is shown without a stack trace. */
export class DataDirectoryError extends Error {
  override name = 'DataDirectoryError'
}

const ACCESS_ERRORS = /^(EACCES|EPERM|EROFS|EEXIST|ENOTDIR|SQLITE_CANTOPEN|SQLITE_READONLY)/

/** Opens `metka.db` in a directory, which is created if missing. */
export function openDataDirectory(dataDir: string) {
  const filename = join(dataDir, 'metka.db')
  try {
    mkdirSync(dataDir, { recursive: true })
    return { filename, ...openDatabase(filename) }
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : ''
    if (!ACCESS_ERRORS.test(code)) throw error
    const user = `${process.getuid?.() ?? '?'}:${process.getgid?.() ?? '?'}`
    throw new DataDirectoryError(
      [
        `Metka cannot write its database ${filename} (${code}).`,
        `The directory ${dataDir} and the files in it must be writable for uid:gid ${user}, which Metka runs as.`,
        `For a directory mounted into the container, run on the host: chown -R ${user} <directory>`,
        'Or set METKA_DATA_DIR to another directory.',
      ].join('\n'),
      { cause: error },
    )
  }
}

let instance: ReturnType<typeof openDataDirectory> | undefined

/** Lazily opens the app database, so importing this module (e.g. while prerendering) has no effects. */
export function getDb(): Db {
  if (!instance) {
    // An empty variable counts as unset, not as the working directory.
    instance = openDataDirectory(resolve(process.env.METKA_DATA_DIR?.trim() || './data'))
    const { applied, filename } = instance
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
