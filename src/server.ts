import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { createGuard, secure } from '@/server/http/guard'

const guard = createGuard()

/** For the dev server and for prerendering the shell. In production, `server/app.ts` answers. */
export default createServerEntry({
  fetch: async (request) => guard(request) ?? secure(await handler.fetch(request)),
})
