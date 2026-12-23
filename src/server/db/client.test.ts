import { afterAll, beforeAll, expect, test } from 'bun:test'
import { chmod, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StartupError } from '../startup-error'
import { closeDb, getDb, openDataDirectory } from './client'

let directory: string
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'metka-db-'))
})
afterAll(() => rm(directory, { recursive: true }))

const messageOf = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    if (error instanceof StartupError) return error.message
    throw error
  }
  return ''
}

test('explains why it cannot write', async () => {
  const file = join(directory, 'file')
  await Bun.write(file, '')
  expect(messageOf(() => openDataDirectory(join(file, 'data')))).toContain('ENOTDIR')

  // root may write everywhere.
  if (process.getuid?.() === 0) return
  const locked = join(directory, 'locked')
  await mkdir(locked)
  await chmod(locked, 0o555)
  const message = messageOf(() => openDataDirectory(locked))
  expect(message).toContain(join(locked, 'metka.db'))
  expect(message).toContain(`chown -R ${process.getuid?.()}:${process.getgid?.()}`)
  expect(messageOf(() => openDataDirectory(join(locked, 'new')))).toContain('EACCES')
})

test.skipIf(process.getuid?.() === 0)(
  'refuses an existing database that it cannot write',
  async () => {
    const existing = join(directory, 'existing')
    openDataDirectory(existing).sqlite.close()
    const file = join(existing, 'metka.db')
    await chmod(file, 0o444)
    expect(messageOf(() => openDataDirectory(existing))).toContain(file)
    expect((await readdir(existing)).toSorted()).toEqual(['metka.db'])
    await chmod(file, 0o644)
    await chmod(existing, 0o555)
    expect(messageOf(() => openDataDirectory(existing))).toContain(`${existing} and the files`)
    // Files of SQLite that a crash has left behind do not make the directory writable.
    await chmod(existing, 0o755)
    const { sqlite } = openDataDirectory(existing)
    await chmod(existing, 0o555)
    expect(messageOf(() => openDataDirectory(existing))).toContain('EACCES')
    await chmod(existing, 0o755)
    sqlite.close()
    openDataDirectory(existing).sqlite.close()
  },
)

test('an empty METKA_DATA_DIR means the default', async () => {
  const cwd = process.cwd()
  const before = process.env.METKA_DATA_DIR
  process.chdir(directory)
  process.env.METKA_DATA_DIR = ''
  try {
    getDb()
    expect(await Bun.file(join(directory, 'data', 'metka.db')).exists()).toBe(true)
    expect(await Bun.file(join(directory, 'metka.db')).exists()).toBe(false)
  } finally {
    closeDb()
    process.chdir(cwd)
    if (before === undefined) delete process.env.METKA_DATA_DIR
    else process.env.METKA_DATA_DIR = before
  }
})
