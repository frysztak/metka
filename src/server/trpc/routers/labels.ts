import { and, desc, eq, isNull, type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import { createId } from '@/lib/id'
import { type LabelDocument, nameSchema, parseDocumentJson } from '@/lib/label'
import { matchesSearch } from '@/lib/text'
import type { Db } from '@/server/db/client'
import { folders, labels } from '@/server/db/schema'
import { notFound, orNotFound } from '../errors'
import { publicProcedure, router } from '../init'
import { byId, documentInput, idSchema } from '../inputs'

/** Everything but the document, which can be megabytes with pictures in it. */
const summary = {
  id: labels.id,
  name: labels.name,
  folderId: labels.folderId,
  revision: labels.revision,
  shape: labels.shape,
  width: labels.width,
  height: labels.height,
  createdAt: labels.createdAt,
  updatedAt: labels.updatedAt,
  lastPrintedAt: labels.lastPrintedAt,
}

export function toDocumentColumns(document: LabelDocument) {
  const { shape, width, height } = document.label
  return { document: JSON.stringify(document), shape, width, height }
}

function assertFolderExists(db: Pick<Db, 'select'>, folderId: string | null | undefined) {
  if (!folderId) return
  const folder = db.select({ id: folders.id }).from(folders).where(eq(folders.id, folderId)).get()
  if (!folder) throw notFound('Folder')
}

const nameCollator = new Intl.Collator('pl', { sensitivity: 'base', numeric: true })

/** "Jar" -> "Jar (2)" -> "Jar (3)": needs no translation. */
function getCopyName(name: string, taken: ReadonlySet<string>): string {
  const base = name.replace(/ \(\d+\)$/, '')
  for (let number = 2; ; number++) {
    const suffix = ` (${number})`
    const candidate = base.slice(0, 200 - suffix.length) + suffix
    if (!taken.has(candidate)) return candidate
  }
}

export const labelsRouter = router({
  /** Without documents: cards load theirs with `get`, see `labelQueryOptions` in `src/lib/labels.ts`. */
  list: publicProcedure
    .input(
      z
        .object({
          /** `null`: labels without a folder. Omit for all. */
          folderId: idSchema.nullable().optional(),
          search: z.string().max(200).optional(),
          sort: z.enum(['updated', 'name']).default('updated'),
          limit: z.int().min(1).max(10_000).optional(),
        })
        .default({ sort: 'updated' }),
    )
    .query(({ ctx, input }) => {
      let filter: SQL | undefined
      if (input.folderId === null) filter = isNull(labels.folderId)
      else if (input.folderId) filter = eq(labels.folderId, input.folderId)
      let rows = ctx.db
        .select(summary)
        .from(labels)
        .where(filter)
        .orderBy(desc(labels.updatedAt), labels.id)
        .all()
      // Not in SQL: SQLite only knows upper and lower case of ASCII letters.
      const search = input.search?.trim()
      if (search) rows = rows.filter((row) => matchesSearch(row.name, search))
      if (input.sort === 'name') rows.sort((a, b) => nameCollator.compare(a.name, b.name))
      return rows.slice(0, input.limit)
    }),

  /**
   * `revision` is not looked at. It is part of the request so that clients (and the service worker,
   * which caches by URL) can keep the answer until the document changes.
   */
  get: publicProcedure
    .input(byId.extend({ revision: z.int().optional() }))
    .query(({ ctx, input }) => {
      const row = orNotFound(
        ctx.db
          .select({ ...summary, document: labels.document })
          .from(labels)
          .where(eq(labels.id, input.id))
          .get(),
        'Label',
      )
      return { ...row, document: parseDocumentJson(row.document) }
    }),

  /** For blank labels, templates and opened files alike; the client builds the document. */
  create: publicProcedure
    .input(
      z.object({
        name: nameSchema,
        document: documentInput,
        folderId: idSchema.nullable().default(null),
      }),
    )
    .mutation(({ ctx, input }) => {
      assertFolderExists(ctx.db, input.folderId)
      const now = Date.now()
      return ctx.db
        .insert(labels)
        .values({
          id: createId(),
          name: input.name,
          folderId: input.folderId,
          ...toDocumentColumns(input.document),
          createdAt: now,
          updatedAt: now,
        })
        .returning(summary)
        .get()
    }),

  /**
   * Saves if `baseRevision` is still the current revision. Otherwise nothing is written and the
   * answer is `conflict` with the current state. To overwrite, save again with its revision.
   */
  updateDocument: publicProcedure
    .input(byId.extend({ baseRevision: z.int().min(1), document: documentInput }))
    .mutation(({ ctx, input }) => {
      const saved = ctx.db
        .update(labels)
        .set({
          ...toDocumentColumns(input.document),
          revision: sql`${labels.revision} + 1`,
          updatedAt: Date.now(),
        })
        .where(and(eq(labels.id, input.id), eq(labels.revision, input.baseRevision)))
        .returning(summary)
        .get()
      if (saved) return { status: 'saved' as const, label: saved }
      const row = orNotFound(
        ctx.db
          .select({ ...summary, document: labels.document })
          .from(labels)
          .where(eq(labels.id, input.id))
          .get(),
        'Label',
      )
      const current = { ...row, document: parseDocumentJson(row.document) }
      return { status: 'conflict' as const, current }
    }),

  rename: publicProcedure
    .input(byId.extend({ name: nameSchema }))
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db
          .update(labels)
          .set({ name: input.name, updatedAt: Date.now() })
          .where(eq(labels.id, input.id))
          .returning(summary)
          .get(),
        'Label',
      ),
    ),

  duplicate: publicProcedure
    .input(byId.extend({ name: nameSchema.optional() }))
    .mutation(({ ctx, input }) => {
      const source = orNotFound(
        ctx.db.select().from(labels).where(eq(labels.id, input.id)).get(),
        'Label',
      )
      const names = ctx.db.select({ name: labels.name }).from(labels).all()
      const name = input.name ?? getCopyName(source.name, new Set(names.map((row) => row.name)))
      const now = Date.now()
      return ctx.db
        .insert(labels)
        .values({
          ...source,
          id: createId(),
          name,
          revision: 1,
          createdAt: now,
          updatedAt: now,
          lastPrintedAt: null,
        })
        .returning(summary)
        .get()
    }),

  /** `folderId: null` takes the label out of its folder. */
  move: publicProcedure
    .input(byId.extend({ folderId: idSchema.nullable() }))
    .mutation(({ ctx, input }) => {
      assertFolderExists(ctx.db, input.folderId)
      return orNotFound(
        ctx.db
          .update(labels)
          .set({ folderId: input.folderId })
          .where(eq(labels.id, input.id))
          .returning(summary)
          .get(),
        'Label',
      )
    }),

  delete: publicProcedure
    .input(byId)
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db.delete(labels).where(eq(labels.id, input.id)).returning({ id: labels.id }).get(),
        'Label',
      ),
    ),

  markPrinted: publicProcedure
    .input(byId)
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db
          .update(labels)
          .set({ lastPrintedAt: Date.now() })
          .where(eq(labels.id, input.id))
          .returning(summary)
          .get(),
        'Label',
      ),
    ),
})
