/**
 * Saves a document shortly after each change, one request at a time. Framework-free; components use
 * `useLabelAutosave` from `labels.ts`.
 */
export type SaveResult<Doc> =
  | { status: 'saved'; revision: number }
  | { status: 'conflict'; current: { revision: number; document: Doc } }

export type AutosaveState<Doc> =
  /** Everything is on the server. */
  | { status: 'saved' }
  /** There are changes that are waiting or being sent. */
  | { status: 'saving' }
  /** The last attempt failed. It is repeated after the next change and by `retry`. */
  | { status: 'error'; error: unknown }
  /** Changed elsewhere. Nothing is saved until `overwrite` or `acceptCurrent` is called. */
  | { status: 'conflict'; current: { revision: number; document: Doc } }

export interface AutosaveOptions<Doc> {
  /** Revision of the document that editing starts from. */
  revision: number
  save: (document: Doc, baseRevision: number) => Promise<SaveResult<Doc>>
  delayMs?: number
}

export class Autosave<Doc> {
  #state: AutosaveState<Doc> = { status: 'saved' }
  #revision: number
  #pending: { document: Doc } | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null
  readonly #listeners = new Set<() => void>()
  readonly #options: AutosaveOptions<Doc>

  constructor(options: AutosaveOptions<Doc>) {
    this.#options = options
    this.#revision = options.revision
  }

  readonly getState = (): AutosaveState<Doc> => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Call with the new document after every change. */
  readonly schedule = (document: Doc): void => {
    this.#pending = { document }
    if (this.#state.status === 'conflict') return
    this.#setState({ status: 'saving' })
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.flush(), this.#options.delayMs ?? 800)
  }

  /** Saves pending changes now. Resolves when done, also if saving failed: check `getState`. */
  readonly flush = async (): Promise<void> => {
    clearTimeout(this.#timer)
    this.#running ??= this.#run().finally(() => {
      this.#running = null
    })
    await this.#running
  }

  readonly retry = (): Promise<void> => this.flush()

  /** Resolves a conflict in favour of the local document. */
  readonly overwrite = async (): Promise<void> => {
    if (this.#state.status !== 'conflict') return
    this.#revision = this.#state.current.revision
    this.#setState({ status: 'saving' })
    await this.flush()
  }

  /** Resolves a conflict in favour of the server. Returns the document to continue with. */
  readonly acceptCurrent = (): Doc | null => {
    if (this.#state.status !== 'conflict') return null
    const { current } = this.#state
    this.#revision = current.revision
    this.#pending = null
    this.#setState({ status: 'saved' })
    return current.document
  }

  async #run(): Promise<void> {
    while (this.#pending && this.#state.status !== 'conflict') {
      const attempt = this.#pending
      this.#pending = null
      this.#setState({ status: 'saving' })
      try {
        // oxlint-disable-next-line no-await-in-loop -- one after the other, each needs the revision
        const result = await this.#options.save(attempt.document, this.#revision)
        if (result.status === 'saved') {
          this.#revision = result.revision
        } else {
          this.#pending ??= attempt
          this.#setState({ status: 'conflict', current: result.current })
        }
      } catch (error) {
        // Newer changes made in the meantime replace the failed ones.
        this.#pending ??= attempt
        this.#setState({ status: 'error', error })
        return
      }
    }
    if (this.#state.status === 'saving') this.#setState({ status: 'saved' })
  }

  #setState(state: AutosaveState<Doc>): void {
    if (state.status === this.#state.status && state.status !== 'error') return
    this.#state = state
    for (const listener of this.#listeners) listener()
  }
}
