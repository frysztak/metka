import { count, eq } from 'drizzle-orm'
import { createId } from '@/lib/id'
import { nameSchema } from '@/lib/label'
import { folders, labels } from '@/server/db/schema'
import { z } from 'zod'
import { orNotFound } from '../errors'
import { publicProcedure, router } from '../init'
import { byId } from '../inputs'

const nameCollator = new Intl.Collator('pl', { sensitivity: 'base', numeric: true })

export const foldersRouter = router({
  /** Folders by name, with numbers of labels for the sidebar and for "18 labels" in the settings. */
  list: publicProcedure.query(({ ctx }) => {
    const rows = ctx.db.select().from(folders).all()
    const counts = new Map(
      ctx.db
        .select({ folderId: labels.folderId, count: count() })
        .from(labels)
        .groupBy(labels.folderId)
        .all()
        .map((row) => [row.folderId, row.count]),
    )
    return {
      folders: rows
        .map((row) => ({ ...row, labelCount: counts.get(row.id) ?? 0 }))
        .toSorted((a, b) => nameCollator.compare(a.name, b.name)),
      totalCount: [...counts.values()].reduce((sum, value) => sum + value, 0),
      unfiledCount: counts.get(null) ?? 0,
    }
  }),

  create: publicProcedure
    .input(z.object({ name: nameSchema }))
    .mutation(({ ctx, input }) =>
      ctx.db
        .insert(folders)
        .values({ id: createId(), name: input.name, createdAt: Date.now() })
        .returning()
        .get(),
    ),

  rename: publicProcedure
    .input(byId.extend({ name: nameSchema }))
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db
          .update(folders)
          .set({ name: input.name })
          .where(eq(folders.id, input.id))
          .returning()
          .get(),
        'Folder',
      ),
    ),

  /** Keeps the labels; they end up without a folder. */
  delete: publicProcedure
    .input(byId)
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db.delete(folders).where(eq(folders.id, input.id)).returning({ id: folders.id }).get(),
        'Folder',
      ),
    ),
})
