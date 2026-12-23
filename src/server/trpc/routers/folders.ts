import { count, eq } from 'drizzle-orm'
import { createId } from '@/lib/id'
import { nameSchema } from '@/lib/label'
import { foldText } from '@/lib/text'
import type { Db } from '@/server/db/client'
import { folders, labels } from '@/server/db/schema'
import { z } from 'zod'
import { conflict, orNotFound } from '../errors'
import { publicProcedure, router } from '../init'
import { byId } from '../inputs'

const nameCollator = new Intl.Collator('pl', { sensitivity: 'base', numeric: true })

/** Whether two folders may not exist side by side: names that differ only in case or diacritics. */
export const isSameFolderName = (a: string, b: string): boolean => foldText(a) === foldText(b)

function assertNameIsFree(db: Pick<Db, 'select'>, name: string, exceptId?: string) {
  const rows = db.select({ id: folders.id, name: folders.name }).from(folders).all()
  if (rows.some((row) => row.id !== exceptId && isSameFolderName(row.name, name))) {
    throw conflict('A folder with this name already exists')
  }
}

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

  /** `CONFLICT` if there is a folder with this name. */
  create: publicProcedure.input(z.object({ name: nameSchema })).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      assertNameIsFree(tx, input.name)
      return tx
        .insert(folders)
        .values({ id: createId(), name: input.name, createdAt: Date.now() })
        .returning()
        .get()
    }),
  ),

  /** `CONFLICT` if another folder has this name. */
  rename: publicProcedure.input(byId.extend({ name: nameSchema })).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      assertNameIsFree(tx, input.name, input.id)
      return orNotFound(
        tx
          .update(folders)
          .set({ name: input.name })
          .where(eq(folders.id, input.id))
          .returning()
          .get(),
        'Folder',
      )
    }),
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
