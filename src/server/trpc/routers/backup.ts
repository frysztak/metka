import { isDeepStrictEqual } from 'node:util'
import { createId } from '@/lib/id'
import {
  type BackupFile,
  backupFileSchema,
  DocumentError,
  FILE_VERSION,
  type LabelDocument,
  LIMITS,
  migrateDocument,
  parseDocumentJson,
} from '@/lib/label'
import { type Settings, settingsSchema } from '@/lib/settings'
import { folders, labels, labelSizes } from '@/server/db/schema'
import { publicProcedure, router } from '../init'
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

export const backupRouter = router({
  /**
   * Everything except printers, whose device ids mean nothing elsewhere. A mutation, although it
   * changes nothing: the service worker caches queries and would hand out an old backup offline.
   */
  export: publicProcedure.mutation(({ ctx }): BackupFile =>
    ctx.db.transaction((tx) => ({
      format: 'metka-backup',
      version: FILE_VERSION,
      exportedAt: Date.now(),
      folders: tx.select().from(folders).orderBy(folders.createdAt).all(),
      labels: tx
        .select()
        .from(labels)
        .orderBy(labels.createdAt)
        .all()
        .map((row) => ({
          id: row.id,
          name: row.name,
          folderId: row.folderId,
          document: parseDocumentJson(row.document),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          lastPrintedAt: row.lastPrintedAt,
        })),
      sizes: tx.select().from(labelSizes).orderBy(labelSizes.createdAt).all(),
      settings: readStoredSettings(tx),
    })),
  ),

  /**
   * Adds the content of a backup without changing anything that exists. What is already here in the
   * same state is skipped, so importing a file twice is harmless. A label that has been edited since
   * is added a second time under a new id. Settings apply only where the user has not chosen one.
   */
  import: publicProcedure.input(backupFileSchema).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      const added = { labels: 0, folders: 0, sizes: 0 }
      const unchanged = { labels: 0, folders: 0, sizes: 0 }
      let invalidLabels = 0

      const existingFolders = tx.select().from(folders).all()
      const folderIds = new Map<string, string>()
      for (const folder of input.folders) {
        const same =
          existingFolders.find((other) => other.id === folder.id && other.name === folder.name) ??
          existingFolders.find((other) => other.name === folder.name)
        if (same) {
          folderIds.set(folder.id, same.id)
          unchanged.folders++
          continue
        }
        const isTaken = existingFolders.some((other) => other.id === folder.id)
        const row = { ...folder, id: isTaken ? createId() : folder.id }
        tx.insert(folders).values(row).run()
        existingFolders.push(row)
        folderIds.set(folder.id, row.id)
        added.folders++
      }

      const existingLabels = new Map(
        tx
          .select({ id: labels.id, name: labels.name, document: labels.document })
          .from(labels)
          .all()
          .map((row) => [row.id, row]),
      )
      for (const label of input.labels) {
        const document = tryMigrate(label.document)
        if (!document) {
          invalidLabels++
          continue
        }
        const existing = existingLabels.get(label.id)
        if (
          existing?.name === label.name &&
          isDeepStrictEqual(tryMigrate(JSON.parse(existing.document)), document)
        ) {
          unchanged.labels++
          continue
        }
        const row = {
          id: existing ? createId() : label.id,
          name: label.name,
          folderId: label.folderId ? (folderIds.get(label.folderId) ?? null) : null,
          ...toDocumentColumns(document),
          createdAt: label.createdAt,
          updatedAt: label.updatedAt,
          lastPrintedAt: label.lastPrintedAt,
        }
        tx.insert(labels).values(row).run()
        existingLabels.set(row.id, row)
        added.labels++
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

      return { added, unchanged, invalidLabels, settings: Object.keys(newSettings).length }
    }),
  ),
})
