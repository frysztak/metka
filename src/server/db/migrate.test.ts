import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { migrationsModulePath, renderMigrationsModule } from '../../../scripts/embed-migrations'
import { applyMigrations, type EmbeddedMigration } from './migrate'

const first: EmbeddedMigration = {
  tag: '0000_a',
  createdAt: 1,
  hash: 'a',
  statements: ['CREATE TABLE a (id INTEGER PRIMARY KEY)'],
}
const second: EmbeddedMigration = {
  tag: '0001_b',
  createdAt: 2,
  hash: 'b',
  statements: ['CREATE TABLE b (id INTEGER PRIMARY KEY)'],
}

test('applies only pending migrations', () => {
  const sqlite = new Database(':memory:')
  expect(applyMigrations(sqlite, [first])).toEqual(['0000_a'])
  expect(applyMigrations(sqlite, [first, second])).toEqual(['0001_b'])
  expect(applyMigrations(sqlite, [first, second])).toEqual([])
})

test('rolls back everything when a migration fails', () => {
  const sqlite = new Database(':memory:')
  const broken = { ...second, statements: ['NOT SQL'] }
  expect(() => applyMigrations(sqlite, [first, broken])).toThrow()
  expect(sqlite.query("SELECT name FROM sqlite_master WHERE name = 'a'").all()).toEqual([])
})

test('embedded migrations match drizzle/ (run `bun run db:generate` if this fails)', async () => {
  expect(await Bun.file(migrationsModulePath).text()).toBe(await renderMigrationsModule())
})
