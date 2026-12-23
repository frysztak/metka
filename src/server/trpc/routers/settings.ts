import { z } from 'zod'
import { settings } from '@/server/db/schema'
import { publicProcedure, router } from '../init'

export const settingsRouter = router({
  list: publicProcedure.query(({ ctx }) =>
    ctx.db.select().from(settings).orderBy(settings.key).all(),
  ),
  set: publicProcedure
    .input(z.object({ key: z.string().min(1).max(100), value: z.string().max(10_000) }))
    .mutation(({ ctx, input }) => {
      const updatedAt = Date.now()
      return ctx.db
        .insert(settings)
        .values({ ...input, updatedAt })
        .onConflictDoUpdate({ target: settings.key, set: { value: input.value, updatedAt } })
        .returning()
        .get()
    }),
})
