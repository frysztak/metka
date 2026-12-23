import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** App-wide preferences. Placeholder schema: extend this file, then run `bun run db:generate`. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  /** Unix epoch in milliseconds. */
  updatedAt: integer('updated_at').notNull(),
})
