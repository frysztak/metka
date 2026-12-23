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
  /** The last attempt failed. Repeated after the next change and by `retry`, nothing else. */
  | { status: 'error'; error: unknown }
  /** Changed elsewhere. Nothing is saved until `overwrite` or `acceptCurrent` is called. */
  | { status: 'conflict'; current: { revision: number; document: Doc } }

export interface AutosaveOptions<Doc> {
  /** Revision of the document that editing starts from. */
  revision: number
  /** `signal`: this attempt is given up, see `retry`. */
  save: (document: Doc, baseRevision: number, signal: AbortSignal) => Promise<SaveResult<Doc>>
  /** Whether an error is about the document itself, so that sending it again is pointless. */
  isAboutDocument?: (error: unknown) => boolean
  delayMs?: number
  /** Whether two documents have the same content. Default: they are the same value. */
  isSame?: (a: Doc, b: Doc) => boolean
}

export class Autosave<Doc> {
  #state: AutosaveState<Doc> = { status: 'saved' }
  #revision: number
  #pending: { document: Doc } | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null
  #attempt: AbortController | null = null
  /** Sent since the last answer, without learning whether the server has saved them. */
  readonly #unconfirmed = new Set<Doc>()
  /** Grows with `discard`, so that an attempt from before does not bring its document back. */
  #generation = 0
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

  /** Sends again at once. An attempt that is still waiting for its answer is given up. */
  readonly retry = async (): Promise<void> => {
    if (this.#attempt) {
      this.#attempt.abort()
      await this.#running
    }
    await this.flush()
  }

  /** Of the last state that is known to be on the server. */
  get revision(): number {
    return this.#revision
  }

  /** Resolves a conflict in favour of the local document. */
  readonly overwrite = async (): Promise<void> => {
    if (this.#state.status !== 'conflict') return
    this.#revision = this.#state.current.revision
    this.#unconfirmed.clear()
    this.#setState({ status: 'saving' })
    await this.flush()
  }

  /** Resolves a conflict in favour of the server. Returns the document to continue with. */
  readonly acceptCurrent = (): Doc | null => {
    if (this.#state.status !== 'conflict') return null
    const { current } = this.#state
    this.#revision = current.revision
    this.#pending = null
    this.#unconfirmed.clear()
    this.#setState({ status: 'saved' })
    return current.document
  }

  /** Drops what is not saved yet. A request that is already on its way cannot be called back. */
  readonly discard = (): void => {
    clearTimeout(this.#timer)
    this.#generation++
    this.#pending = null
    this.#setState({ status: 'saved' })
  }

  async #run(): Promise<void> {
    while (this.#pending && this.#state.status !== 'conflict') {
      const attempt = this.#pending
      const generation = this.#generation
      this.#pending = null
      const controller = new AbortController()
      this.#attempt = controller
      this.#setState({ status: 'saving' })
      try {
        // oxlint-disable-next-line no-await-in-loop -- one after the other, each needs the revision
        const result = await this.#save(attempt.document, controller.signal)
        if (result.status === 'saved') {
          this.#revision = result.revision
          this.#unconfirmed.clear()
        } else if (generation !== this.#generation) {
          continue
        } else if (this.#isOwn(result.current.document, attempt.document)) {
          // An earlier attempt was saved after all, only its answer got lost.
          this.#revision = result.current.revision
          this.#unconfirmed.clear()
          if (!this.#isSame(result.current.document, attempt.document)) this.#pending ??= attempt
        } else {
          this.#pending ??= attempt
          this.#setState({ status: 'conflict', current: result.current })
        }
      } catch (error) {
        if (generation !== this.#generation) continue
        this.#unconfirmed.add(attempt.document)
        // Newer changes made in the meantime replace the failed ones, and may be the remedy.
        const isRemedied = this.#pending !== null && this.#options.isAboutDocument?.(error)
        if (isRemedied) continue
        this.#pending ??= attempt
        this.#setState({ status: 'error', error })
        return
      } finally {
        this.#attempt = null
      }
    }
    if (this.#state.status === 'saving') this.#setState({ status: 'saved' })
  }

  #save(document: Doc, signal: AbortSignal): Promise<SaveResult<Doc>> {
    return this.#options.save(document, this.#revision, signal)
  }

  #isSame(a: Doc, b: Doc): boolean {
    return (this.#options.isSame ?? Object.is)(a, b)
  }

  #isOwn(document: Doc, attempted: Doc): boolean {
    return [attempted, ...this.#unconfirmed].some((sent) => this.#isSame(document, sent))
  }

  #setState(state: AutosaveState<Doc>): void {
    if (state.status === this.#state.status && state.status !== 'error') return
    this.#state = state
    for (const listener of this.#listeners) listener()
  }
}
