import { defaultSettings, type Settings, settingsSchema } from '@/lib/settings'
import type { Db } from '@/server/db/client'
import { settings } from '@/server/db/schema'
import { publicProcedure, router } from '../init'

type SettingsDb = Pick<Db, 'select' | 'insert'>

/** The settings that were changed from their defaults. Invalid stored values are ignored. */
export function readStoredSettings(db: SettingsDb): Partial<Settings> {
  const stored: Record<string, unknown> = {}
  for (const { key, value } of db.select().from(settings).all()) {
    const schema = Object.entries(settingsSchema.shape).find(([name]) => name === key)?.[1]
    try {
      const result = schema?.safeParse(JSON.parse(value))
      if (result?.success) stored[key] = result.data
    } catch {
      // Not JSON.
    }
  }
  return settingsSchema.partial().parse(stored)
}

export function writeSettings(db: SettingsDb, values: Partial<Settings>): void {
  const updatedAt = Date.now()
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue
    const row = { value: JSON.stringify(value), updatedAt }
    db.insert(settings)
      .values({ key, ...row })
      .onConflictDoUpdate({ target: settings.key, set: row })
      .run()
  }
}

const readSettings = (db: SettingsDb): Settings => ({
  ...defaultSettings,
  ...readStoredSettings(db),
})

export const settingsRouter = router({
  get: publicProcedure.query(({ ctx }) => readSettings(ctx.db)),
  /** Changes the given settings and returns all of them. */
  update: publicProcedure.input(settingsSchema.partial()).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      writeSettings(tx, input)
      return readSettings(tx)
    }),
  ),
})
