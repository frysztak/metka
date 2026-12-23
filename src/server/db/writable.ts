import type { Database } from 'bun:sqlite'
import { statfsSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Commits a change that changes nothing. SQLite opens a file read-only if it may not write it, and
 * says so only on the first write. `BEGIN IMMEDIATE` or a write that is rolled back is not enough:
 * the first succeeds on a read-only database, the second never reaches a disk that is full.
 */
export function probeWrite(sqlite: Database): void {
  const row = sqlite.query<{ user_version: number }, []>('PRAGMA user_version').get()
  sqlite.run(`PRAGMA user_version = ${row?.user_version ?? 0}`)
}

const WRITE_FAILURES = /^SQLITE_(READONLY|FULL|IOERR|CANTOPEN)/

/** Databases whose last write failed for a reason outside of Metka. */
const failing = new WeakSet<Database>()

/** Looks at an error of a request; `hasWriteFailed` tells about it from then on. */
export function noteWriteFailure(sqlite: Database, error: unknown): void {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ('code' in cause && WRITE_FAILURES.test(String(cause.code))) failing.add(sqlite)
  }
}

/** The largest label, once in the write-ahead log and once in the database, and some more. */
const MIN_FREE_BYTES = 64 * 1024 * 1024

/** On a full disk the tiny change of `probeWrite` may still fit, although no label does. */
function hasSpace({ filename }: Database): boolean {
  if (!filename || filename === ':memory:') return true
  const { bavail, bsize } = statfsSync(dirname(filename))
  return bavail * bsize >= MIN_FREE_BYTES
}

/** Whether writing still fails after it has failed before. Costs nothing as long as all is well. */
export function hasWriteFailed(sqlite: Database): boolean {
  if (!failing.has(sqlite)) return false
  try {
    probeWrite(sqlite)
    if (!hasSpace(sqlite)) return true
    failing.delete(sqlite)
    return false
  } catch {
    return true
  }
}
