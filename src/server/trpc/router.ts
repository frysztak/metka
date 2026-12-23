import { router } from './init'
import { health } from './routers/health'
import { settingsRouter } from './routers/settings'

export const appRouter = router({
  health,
  settings: settingsRouter,
})

export type AppRouter = typeof appRouter
