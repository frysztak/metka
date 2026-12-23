import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { createGuard, secure } from '@/server/http/guard'

const guard = createGuard()

/** The dev server has only this; in production `server/app.ts` checks requests for files too. */
export default createServerEntry({
  fetch: async (request) => guard(request) ?? secure(await handler.fetch(request)),
})

/** Used by `server/main.ts` to migrate on start and to close the database on shutdown. */
export { closeDb, getDb } from '@/server/db/client'
