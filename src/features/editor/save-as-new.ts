import type { LabelDocument } from '@/lib/label'
import { trpcClient } from '@/lib/trpc'

export interface SavedCopy {
  id: string
  revision: number
  document: LabelDocument
}

type Api = Pick<typeof trpcClient, 'labels'>

/**
 * Creates a label from what is in the editor, including changes made while that takes. Returns its
 * id. `created` keeps the new label if it fails half way, for the next attempt.
 */
export async function saveAsNew(
  options: {
    name: string
    created: { current: SavedCopy | null }
    getDocument: () => LabelDocument
  },
  api: Api = trpcClient,
): Promise<string> {
  const { name, created, getDocument } = options
  if (!created.current) {
    const document = getDocument()
    const { id, revision } = await api.labels.create.mutate({ name, document })
    created.current = { id, revision, document }
  }
  let copy = created.current
  while (getDocument() !== copy.document) {
    const document = getDocument()
    const { id, revision: baseRevision } = copy
    // oxlint-disable-next-line no-await-in-loop -- until nothing has changed in the meantime
    const result = await api.labels.updateDocument.mutate({ id, document, baseRevision })
    const { revision } = result.status === 'saved' ? result.label : result.current
    copy = { id, revision, document: result.status === 'saved' ? document : copy.document }
    created.current = copy
  }
  return copy.id
}
