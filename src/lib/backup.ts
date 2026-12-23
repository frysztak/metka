/**
 * Saves and restores backups. Both work in batches, so that neither the browser nor the server ever
 * holds all labels at once, and no request gets larger the more labels there are.
 */
import type { TRPCClient } from '@trpc/client'
import type { AppRouter } from '@/server/trpc/router'
import { type BackupFile, FILE_VERSION } from './label'

type BackupApi = TRPCClient<AppRouter>['backup']

export interface BackupProgress {
  /** Labels. */
  done: number
  total: number
}

interface Options {
  onProgress?: (progress: BackupProgress) => void
  signal?: AbortSignal
}

export interface ExportedBackup {
  file: Blob
  exportedAt: number
  /** Labels that this version of Metka cannot read. They are in the file as they are. */
  unreadableLabels: number
}

export async function exportBackup(
  api: BackupApi,
  { onProgress, signal }: Options = {},
): Promise<ExportedBackup> {
  // Text of labels goes into blobs at once, which browsers may keep on disk.
  const parts: BlobPart[] = [`{"format":"metka-backup","version":${FILE_VERSION},"labels":[`]
  let cursor: Awaited<ReturnType<typeof api.exportLabels.mutate>>['nextCursor'] = null
  let done = 0
  let unreadableLabels = 0
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
    const page = await api.exportLabels.mutate({ cursor }, { signal })
    if (page.labels.length > 0) {
      const text = page.labels.map((label) => JSON.stringify(label)).join(',')
      parts.push(new Blob([done > 0 ? ',' : '', text]))
    }
    done += page.labels.length
    unreadableLabels += page.unreadable
    cursor = page.nextCursor
    // Labels may be added or deleted meanwhile.
    onProgress?.({ done, total: Math.max(done, page.total) })
  } while (cursor)
  // Afterwards, so that the folders of all labels exist by now.
  const rest = await api.exportRest.mutate(undefined, { signal })
  parts.push('],', JSON.stringify(rest).slice(1))
  return {
    file: new Blob(parts, { type: 'application/json' }),
    exportedAt: rest.exportedAt,
    unreadableLabels,
  }
}

export interface ImportSummary {
  added: { labels: number; folders: number; sizes: number }
  unchanged: { labels: number; folders: number; sizes: number }
  settings: number
  invalidLabels: number
}

/**
 * Adds the content of a backup. If it fails half way, what has been added stays; importing the same
 * file again adds only the rest.
 */
export async function importBackup(
  api: BackupApi,
  backup: BackupFile,
  { onProgress, signal }: Options = {},
): Promise<ImportSummary> {
  const { exportedAt, folders, sizes, settings, labelCount } = backup
  onProgress?.({ done: 0, total: labelCount })
  const rest = await api.importRest.mutate({ exportedAt, folders, sizes, settings }, { signal })
  const summary: ImportSummary = {
    added: { ...rest.added, labels: 0 },
    unchanged: { ...rest.unchanged, labels: 0 },
    settings: rest.settings,
    invalidLabels: 0,
  }
  const folderIds = new Map(rest.folderIds.map(({ from, to }) => [from, to]))
  let done = 0
  for await (const { labels, invalid } of backup.readLabels()) {
    summary.invalidLabels += invalid
    if (labels.length > 0) {
      const result = await api.importLabels.mutate(
        {
          labels: labels.map((label) => ({
            ...label,
            folderId: label.folderId === null ? null : (folderIds.get(label.folderId) ?? null),
          })),
        },
        { signal },
      )
      summary.added.labels += result.added
      summary.unchanged.labels += result.unchanged
      summary.invalidLabels += result.invalid
    }
    done += labels.length + invalid
    onProgress?.({ done, total: labelCount })
  }
  return summary
}
