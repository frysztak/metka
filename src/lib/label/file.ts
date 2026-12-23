/** The open file formats: one label (`metka-label`) and a complete backup (`metka-backup`). */
import { z } from 'zod'
import { DocumentError, type DocumentErrorCode, migrateDocument } from './migrate'
import { type LabelDocument, labelDefinitionSchema, LIMITS } from './schema'

export const FILE_VERSION = 1
/** Applies to backups; a single label is limited by `LIMITS.documentLength`. */
export const MAX_FILE_LENGTH = 100_000_000

export const nameSchema = z.string().trim().min(1).max(LIMITS.nameLength)
const timestamp = z.int().min(0)
const id = z.string().min(1).max(64)

/** Documents are validated one by one, so that a broken label does not spoil a whole backup. */
const labelFileSchema = z.object({
  format: z.literal('metka-label'),
  version: z.literal(FILE_VERSION),
  exportedAt: timestamp,
  name: nameSchema,
  document: z.unknown(),
})

export const backupFileSchema = z.object({
  format: z.literal('metka-backup'),
  version: z.literal(FILE_VERSION),
  exportedAt: timestamp,
  folders: z.array(z.object({ id, name: nameSchema, createdAt: timestamp })).max(10_000),
  labels: z
    .array(
      z.object({
        id,
        name: nameSchema,
        folderId: id.nullable(),
        document: z.unknown(),
        createdAt: timestamp,
        updatedAt: timestamp,
        lastPrintedAt: timestamp.nullable(),
      }),
    )
    .max(100_000),
  sizes: z
    .array(
      z.object({
        id,
        name: nameSchema.nullable(),
        label: labelDefinitionSchema,
        createdAt: timestamp,
      }),
    )
    .max(10_000),
  settings: z.record(z.string(), z.unknown()),
})

export type LabelFile = Omit<z.infer<typeof labelFileSchema>, 'document'> & {
  document: LabelDocument
}
export type BackupFile = z.infer<typeof backupFileSchema>

export function createLabelFile(name: string, document: LabelDocument): LabelFile {
  return { format: 'metka-label', version: FILE_VERSION, exportedAt: Date.now(), name, document }
}

export type ParsedFile =
  | { kind: 'label'; file: LabelFile }
  | { kind: 'backup'; file: BackupFile }
  | { kind: 'error'; code: DocumentErrorCode }

/** Reads the text of a file the user picked. Accepts both formats; never throws. */
export function parseMetkaFile(text: string): ParsedFile {
  if (text.length > MAX_FILE_LENGTH) return { kind: 'error', code: 'too-large' }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { kind: 'error', code: 'invalid' }
  }
  const header = z.object({ format: z.string(), version: z.int() }).safeParse(value)
  if (!header.success) return { kind: 'error', code: 'invalid' }
  if (header.data.version > FILE_VERSION) return { kind: 'error', code: 'newer-version' }

  const backup = backupFileSchema.safeParse(value)
  if (backup.success) return { kind: 'backup', file: backup.data }
  const label = labelFileSchema.safeParse(value)
  if (!label.success) return { kind: 'error', code: 'invalid' }
  if (text.length > LIMITS.documentLength) return { kind: 'error', code: 'too-large' }
  try {
    return {
      kind: 'label',
      file: { ...label.data, document: migrateDocument(label.data.document) },
    }
  } catch (error) {
    return { kind: 'error', code: error instanceof DocumentError ? error.code : 'invalid' }
  }
}
