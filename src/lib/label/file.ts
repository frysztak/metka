/** The open file formats: one label (`metka-label`) and a complete backup (`metka-backup`). */
import { z } from 'zod'
import { type ByteRange, scanBackup } from './file-scanner'
import { DocumentError, type DocumentErrorCode, migrateDocument } from './migrate'
import { type LabelDocument, labelDefinitionSchema, LIMITS } from './schema'

export const FILE_VERSION = 1
/** Bytes of a file without the labels of a backup. Those are read in parts, however many. */
const MAX_HEAD_BYTES = 64_000_000
/** Bytes of one label in a backup. JSON needs up to six for a character. */
const MAX_LABEL_BYTES = LIMITS.documentLength * 6
/** Labels are read, sent and stored in batches of about this size, or one by one if larger. */
export const BACKUP_BATCH = { bytes: 16_000_000, labels: 500 } as const

export const nameSchema = z.string().trim().min(1).max(LIMITS.nameLength)
/** Nothing in a file can be from the future. Such values, and those that no `Date` can hold, become now. */
const timestamp = z
  .int()
  .min(0)
  .transform((value) => Math.min(value, Date.now()))
const id = z.string().min(1).max(64)

const labelFileSchema = z.object({
  format: z.literal('metka-label'),
  version: z.literal(FILE_VERSION),
  exportedAt: timestamp,
  name: nameSchema,
  document: z.unknown(),
})

/** The document is validated on the server, where a broken one is counted and skipped. */
export const backupLabelSchema = z.object({
  id,
  name: nameSchema,
  folderId: id.nullable(),
  document: z.unknown(),
  createdAt: timestamp,
  updatedAt: timestamp,
  lastPrintedAt: timestamp.nullable(),
})

/** Everything in a backup except the labels. */
export const backupRestSchema = z.object({
  exportedAt: timestamp,
  folders: z.array(z.object({ id, name: nameSchema, createdAt: timestamp })),
  sizes: z.array(
    z.object({
      id,
      name: nameSchema.nullable(),
      label: labelDefinitionSchema,
      createdAt: timestamp,
    }),
  ),
  settings: z.record(z.string(), z.unknown()),
})

const backupHeadSchema = backupRestSchema.extend({
  format: z.literal('metka-backup'),
  version: z.literal(FILE_VERSION),
  /** The scanner has taken them out. */
  labels: z.array(z.unknown()).length(0),
})

export type LabelFile = Omit<z.infer<typeof labelFileSchema>, 'document'> & {
  document: LabelDocument
}
export type BackupLabel = z.infer<typeof backupLabelSchema>
export type BackupRest = z.infer<typeof backupRestSchema>

export interface LabelBatch {
  labels: BackupLabel[]
  /** Entries that are no labels at all. */
  invalid: number
}

/** A backup file whose labels are read on demand, because all of them may not fit into memory. */
export interface BackupFile extends BackupRest {
  labelCount: number
  readLabels: () => AsyncGenerator<LabelBatch, void>
}

export function createLabelFile(name: string, document: LabelDocument): LabelFile {
  return { format: 'metka-label', version: FILE_VERSION, exportedAt: Date.now(), name, document }
}

export type ParsedFile =
  | { kind: 'label'; file: LabelFile }
  | { kind: 'backup'; file: BackupFile }
  | { kind: 'error'; code: DocumentErrorCode }

const failed = (code: DocumentErrorCode): ParsedFile => ({ kind: 'error', code })

/** Reads a file the user picked. Accepts both formats; never throws. */
export async function openMetkaFile(file: Blob): Promise<ParsedFile> {
  try {
    const { head, labels } = await scanBackup(file)
    if (head.reduce((sum, part) => sum + part.size, 0) > MAX_HEAD_BYTES) return failed('too-large')
    const text = await Promise.all(head.map((part) => part.text()))
    return parseHead(JSON.parse(text.join('')), file, labels)
  } catch (error) {
    // Not JSON, or the browser cannot read the file.
    return failed(error instanceof DocumentError ? error.code : 'invalid')
  }
}

function parseHead(value: unknown, file: Blob, labels: readonly ByteRange[]): ParsedFile {
  const header = z.object({ format: z.string(), version: z.int() }).safeParse(value)
  if (!header.success) return failed('invalid')
  if (header.data.version > FILE_VERSION) return failed('newer-version')

  const backup = backupHeadSchema.safeParse(value)
  if (backup.success) {
    const { exportedAt, folders, sizes, settings } = backup.data
    const readLabels = () => readBatches(file, labels)
    return {
      kind: 'backup',
      file: { exportedAt, folders, sizes, settings, labelCount: labels.length, readLabels },
    }
  }
  const label = labelFileSchema.safeParse(value)
  if (!label.success) return failed('invalid')
  const document = migrateDocument(label.data.document)
  // Not the length of the file, which may be indented.
  if (JSON.stringify(document).length > LIMITS.documentLength) return failed('too-large')
  return { kind: 'label', file: { ...label.data, document } }
}

async function* readBatches(
  file: Blob,
  ranges: readonly ByteRange[],
): AsyncGenerator<LabelBatch, void> {
  let index = 0
  while (index < ranges.length) {
    const first = ranges[index]
    if (!first) return
    if (first.end - first.start > MAX_LABEL_BYTES) {
      yield { labels: [], invalid: 1 }
      index++
      continue
    }
    let count = 1
    while (count < BACKUP_BATCH.labels) {
      const next = ranges[index + count]
      if (!next || next.end - first.start > BACKUP_BATCH.bytes) break
      count++
    }
    const batch = ranges.slice(index, index + count)
    // oxlint-disable-next-line no-await-in-loop -- one batch in memory at a time
    const entries = await readEntries(file, batch)
    const labels = entries.flatMap((entry) => {
      const result = backupLabelSchema.safeParse(entry)
      return result.success ? [result.data] : []
    })
    yield { labels, invalid: count - labels.length }
    index += count
  }
}

/** Parses neighbouring entries of the list of labels. Unreadable ones become `undefined`. */
async function readEntries(file: Blob, ranges: readonly ByteRange[]): Promise<unknown[]> {
  const parse = async (start = 0, end = 0): Promise<unknown[]> =>
    JSON.parse(`[${await file.slice(start, end).text()}]`)
  try {
    return await parse(ranges[0]?.start, ranges.at(-1)?.end)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return Promise.all(
      ranges.map(({ start, end }) =>
        parse(start, end).then(
          ([entry]) => entry,
          () => undefined,
        ),
      ),
    )
  }
}
