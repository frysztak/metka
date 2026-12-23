import handler, { createServerEntry } from '@tanstack/react-start/server-entry'

export default createServerEntry({ fetch: (request) => handler.fetch(request) })

/** Used by `server/main.ts` to migrate on start and to close the database on shutdown. */
export { closeDb, getDb } from '@/server/db/client'
