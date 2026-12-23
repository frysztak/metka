import type { LabelDocument } from '@/lib/label'
import { trpcClient } from '@/lib/trpc'

interface SavedCopy {
  id: string
  revision: number
  document: LabelDocument
}

type Api = Pick<typeof trpcClient, 'labels'>

/** Saves the content of the editor as a new label, however often and however fast it is asked to. */
export class LabelCopier {
  /** Kept after a failure half way: the next attempt continues with it instead of creating another. */
  #created: SavedCopy | null = null
  #running: Promise<string> | null = null
  readonly #api: Api

  constructor(api: Api = trpcClient) {
    this.#api = api
  }

  get isSaving(): boolean {
    return this.#running !== null
  }

  /** Includes changes made while it takes. Returns the id. Called meanwhile, it joins the first call. */
  save(name: string, getDocument: () => LabelDocument): Promise<string> {
    this.#running ??= this.#save(name, getDocument).finally(() => {
      this.#running = null
    })
    return this.#running
  }

  async #save(name: string, getDocument: () => LabelDocument): Promise<string> {
    const { labels } = this.#api
    if (!this.#created) {
      const document = getDocument()
      const { id, revision } = await labels.create.mutate({ name, document })
      this.#created = { id, revision, document }
    }
    let copy = this.#created
    while (getDocument() !== copy.document) {
      const document = getDocument()
      const { id, revision: baseRevision } = copy
      // oxlint-disable-next-line no-await-in-loop -- until nothing has changed in the meantime
      const result = await labels.updateDocument.mutate({ id, document, baseRevision })
      const { revision } = result.status === 'saved' ? result.label : result.current
      copy = { id, revision, document: result.status === 'saved' ? document : copy.document }
      this.#created = copy
    }
    return copy.id
  }
}
