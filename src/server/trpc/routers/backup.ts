import { and, asc, count, eq, gt, inArray, or, sql } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { createId } from '@/lib/id'
import {
  BACKUP_BATCH,
  type BackupLabel,
  backupLabelSchema,
  type BackupRest,
  backupRestSchema,
  DocumentError,
  type LabelDocument,
  LIMITS,
  migrateDocument,
} from '@/lib/label'
import { type Settings, settingsSchema } from '@/lib/settings'
import { folders, labels, labelSizes } from '@/server/db/schema'
import { publicProcedure, router } from '../init'
import { idSchema } from '../inputs'
import { isSameFolderName } from './folders'
import { toDocumentColumns } from './labels'
import { readStoredSettings, writeSettings } from './settings'

function tryMigrate(value: unknown): LabelDocument | null {
  try {
    const document = migrateDocument(value)
    return JSON.stringify(document).length <= LIMITS.documentLength ? document : null
  } catch (error) {
    if (error instanceof DocumentError) return null
    throw error
  }
}

/** For stored documents, which are not JSON only if someone has tampered with the database. */
function tryParseJson(json: string): unknown {
  try {
    return JSON.parse(json)
  } catch {
    return json
  }
}

/**
 * Id for the copy of a label whose original has been edited since. Always the same for the same
 * content, so that importing the file again finds the copy.
 */
const getCopyId = ({ id, name, document }: BackupLabel): string =>
  createHash('sha256')
    .update(JSON.stringify([id, name, document]))
    .digest('hex')
    .slice(0, 32)

/**
 * Used by `src/lib/backup.ts`, which puts the file together and takes it apart. Printers are not
 * included, because their device ids mean nothing elsewhere. Exporting uses mutations, although it
 * changes nothing: the service worker caches queries and would hand out an old backup offline.
 */
export const backupRouter = router({
  /** One page of labels. A label that cannot be read is included as it is and counted. */
  exportLabels: publicProcedure
    .input(z.object({ cursor: z.object({ createdAt: z.int(), id: idSchema }).nullable() }))
    .mutation(({ ctx, input: { cursor } }) =>
      ctx.db.transaction((tx) => {
        const next = tx
          .select({
            id: labels.id,
            createdAt: labels.createdAt,
            // Unlike length(), this does not load the document.
            bytes: sql<number>`octet_length(${labels.document})`,
          })
          .from(labels)
          .where(
            cursor
              ? or(
                  gt(labels.createdAt, cursor.createdAt),
                  and(eq(labels.createdAt, cursor.createdAt), gt(labels.id, cursor.id)),
                )
              : undefined,
          )
          .orderBy(asc(labels.createdAt), asc(labels.id))
          // One more than fits, to know whether there is another page.
          .limit(BACKUP_BATCH.labels + 1)
          .all()
        let size = 0
        let bytes = 0
        for (const row of next.slice(0, BACKUP_BATCH.labels)) {
          bytes += row.bytes
          if (size > 0 && bytes > BACKUP_BATCH.bytes) break
          size++
        }
        const page = next.slice(0, size)
        const last = page.at(-1)
        const rows = tx
          .select()
          .from(labels)
          .where(
            inArray(
              labels.id,
              page.map((row) => row.id),
            ),
          )
          .orderBy(asc(labels.createdAt), asc(labels.id))
          .all()

        let unreadable = 0
        const exported = rows.map((row): BackupLabel => {
          const value = tryParseJson(row.document)
          const document = tryMigrate(value)
          if (!document) unreadable++
          return {
            id: row.id,
            name: row.name,
            folderId: row.folderId,
            document: document ?? value,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            lastPrintedAt: row.lastPrintedAt,
          }
        })
        const total = tx.select({ count: count() }).from(labels).get()?.count ?? 0
        const nextCursor =
          last && next.length > size ? { createdAt: last.createdAt, id: last.id } : null
        return { labels: exported, unreadable, total, nextCursor }
      }),
    ),

  exportRest: publicProcedure.mutation(({ ctx }): BackupRest =>
    ctx.db.transaction((tx) => ({
      exportedAt: Date.now(),
      folders: tx.select().from(folders).orderBy(folders.createdAt).all(),
      sizes: tx.select().from(labelSizes).orderBy(labelSizes.createdAt).all(),
      settings: readStoredSettings(tx),
    })),
  ),

  /**
   * Adds folders, sizes and settings without changing anything that exists. A folder that is here
   * under the same id or name is used instead. Settings apply only where the user has not chosen
   * one. `folderIds` tells where the labels of each folder belong.
   */
  importRest: publicProcedure.input(backupRestSchema).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      const added = { folders: 0, sizes: 0 }
      const unchanged = { folders: 0, sizes: 0 }

      const existingFolders = tx.select().from(folders).all()
      const folderIds: { from: string; to: string }[] = []
      for (const folder of input.folders) {
        const same =
          // The same folder, perhaps renamed since.
          existingFolders.find((other) => other.id === folder.id) ??
          existingFolders.find((other) => isSameFolderName(other.name, folder.name))
        folderIds.push({ from: folder.id, to: same?.id ?? folder.id })
        if (same) {
          unchanged.folders++
          continue
        }
        tx.insert(folders).values(folder).run()
        existingFolders.push(folder)
        added.folders++
      }

      const existingSizes = tx.select().from(labelSizes).all()
      for (const size of input.sizes) {
        const isSame = existingSizes.some(
          (other) => other.name === size.name && isDeepStrictEqual(other.label, size.label),
        )
        if (isSame) {
          unchanged.sizes++
          continue
        }
        const isTaken = existingSizes.some((other) => other.id === size.id)
        const row = { ...size, id: isTaken ? createId() : size.id }
        tx.insert(labelSizes).values(row).run()
        existingSizes.push(row)
        added.sizes++
      }

      const stored = readStoredSettings(tx)
      const imported: Record<string, unknown> = {}
      for (const [key, schema] of Object.entries(settingsSchema.shape)) {
        const result = schema.safeParse(input.settings[key])
        if (result.success && !(key in stored)) imported[key] = result.data
      }
      const newSettings: Partial<Settings> = settingsSchema.partial().parse(imported)
      writeSettings(tx, newSettings)

      return { added, unchanged, folderIds, settings: Object.keys(newSettings).length }
    }),
  ),

  /**
   * Adds a batch of labels; `folderId` is one of this server. Labels that are here in the same state
   * are skipped. One that has been edited since is added a second time, but only once, however
   * often the file is imported.
   */
  importLabels: publicProcedure
    .input(z.object({ labels: z.array(backupLabelSchema).max(BACKUP_BATCH.labels) }))
    .mutation(({ ctx, input }) =>
      ctx.db.transaction((tx) => {
        const result = { added: 0, unchanged: 0, invalid: 0 }
        const existingFolders = tx.select({ id: folders.id }).from(folders).all()
        const folderIds = new Set(existingFolders.map((folder) => folder.id))
        const find = (id: string) =>
          tx
            .select({ name: labels.name, document: labels.document })
            .from(labels)
            .where(eq(labels.id, id))
            .get()

        for (const label of input.labels) {
          const document = tryMigrate(label.document)
          if (!document) {
            result.invalid++
            continue
          }
          const existing = find(label.id)
          const isSame =
            existing?.name === label.name &&
            isDeepStrictEqual(tryMigrate(tryParseJson(existing.document)), document)
          const id = existing ? getCopyId(label) : label.id
          if (isSame || (existing && find(id))) {
            result.unchanged++
            continue
          }
          tx.insert(labels)
            .values({
              id,
              name: label.name,
              folderId: label.folderId && folderIds.has(label.folderId) ? label.folderId : null,
              ...toDocumentColumns(document),
              createdAt: label.createdAt,
              updatedAt: label.updatedAt,
              lastPrintedAt: label.lastPrintedAt,
            })
            .run()
          result.added++
        }
        return result
      }),
    ),
})
