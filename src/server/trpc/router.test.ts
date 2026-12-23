import { describe, expect, test } from 'bun:test'
import { openDatabase } from '@/server/db/client'
import { createCallerFactory } from './init'
import { appRouter } from './router'

const createCaller = createCallerFactory(appRouter)

describe('appRouter', () => {
  test('health reports the migrated database', async () => {
    const caller = createCaller({ db: openDatabase(':memory:').db })
    expect(await caller.health()).toMatchObject({ status: 'ok', migrations: 1 })
  })

  test('settings.set upserts by key', async () => {
    const caller = createCaller({ db: openDatabase(':memory:').db })
    await caller.settings.set({ key: 'units', value: 'mm' })
    await caller.settings.set({ key: 'units', value: 'in' })
    expect(await caller.settings.list()).toMatchObject([{ key: 'units', value: 'in' }])
  })
})
