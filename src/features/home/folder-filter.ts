/** `?folder=` of Home: a folder id, or one of these. */
export const ALL_LABELS = 'all'
export const UNFILED = 'none'

export interface HomeSearch {
  folder?: string
}

export function parseHomeSearch(search: Record<string, unknown>): HomeSearch {
  const { folder } = search
  // The router parses ids that look like numbers.
  const id = typeof folder === 'number' ? String(folder) : folder
  return typeof id === 'string' && id !== '' ? { folder: id } : {}
}

export function filterByFolder<T extends { folderId: string | null }>(
  labels: readonly T[],
  folder: string | undefined,
): T[] {
  if (folder === undefined || folder === ALL_LABELS) return [...labels]
  const id = folder === UNFILED ? null : folder
  return labels.filter((label) => label.folderId === id)
}
