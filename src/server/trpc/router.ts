import { router } from './init'
import { backupRouter } from './routers/backup'
import { foldersRouter } from './routers/folders'
import { health } from './routers/health'
import { labelsRouter } from './routers/labels'
import { printersRouter } from './routers/printers'
import { settingsRouter } from './routers/settings'
import { sizesRouter } from './routers/sizes'

export const appRouter = router({
  health,
  labels: labelsRouter,
  folders: foldersRouter,
  printers: printersRouter,
  sizes: sizesRouter,
  settings: settingsRouter,
  backup: backupRouter,
})

export type AppRouter = typeof appRouter
