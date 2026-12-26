/**
 * State of an open editor, outside React: dragging changes it many times a second, and only the
 * canvas and the position fields follow that. Components read it with `useEditor`.
 */
import {
  type ElementPatch,
  expandGroups,
  getCanvasSize,
  getElement,
  isSameDocument,
  type LabelDefinition,
  type LabelDocument,
  type LabelElement,
  patchElements,
  type Point,
  type Rect,
  setLabel,
  type Size,
  type SnapGuide,
  togglePicked,
} from '@/lib/label'
import { amend, commit, createHistory, type History, redo, seal, select, undo } from './history'
import {
  clampView,
  fitView,
  getInitialMaxScale,
  getNextScale,
  type Insets,
  SCALE_100,
  type View,
  zoomAt,
} from './viewport'

/** What a gesture, or pointing at a value in a list, shows before it is committed. */
export interface LiveState {
  /** The committed document it was computed from. */
  base: LabelDocument
  document: LabelDocument
  guides: readonly SnapGuide[]
  kind: 'move' | 'resize' | 'rotate' | 'style'
}

export interface EditorState {
  history: History
  live: LiveState | null
  /** Selection rectangle being drawn, in mm. */
  marquee: Rect | null
  /** Element under the mouse. */
  hoveredId: string | null
  /** Text element edited in place. */
  editingId: string | null
  view: View
  canvasSize: Size
  /** The view follows the size of the canvas and the label until the user zooms or scrolls. */
  autoFit: boolean
  showGrid: boolean
  /** Shows the raster the printer gets. */
  preview: boolean
  /** Taps add to the selection, for touch screens without Shift. */
  multiSelect: boolean
  /** The last change of the label's size, while its content can still be scaled or not. */
  resize: { base: LabelDocument; result: LabelDocument; scaled: boolean } | null
  /** Grows when fonts or pictures have been loaded and the label has to be drawn again. */
  resourceVersion: number
}

export interface EditorStoreOptions {
  document: LabelDocument
  /** Called with every new state of the document that has to be saved. */
  onChange: (document: LabelDocument) => void
  /** Updates what follows from the text, see `reflowDocument`. */
  reflow: (document: LabelDocument) => LabelDocument
  /** Loads missing fonts and pictures, or returns `null` if there are none. */
  load: (document: LabelDocument) => Promise<unknown> | null
  showGrid?: boolean
  now?: () => number
}

export interface EditOptions {
  /** See `CommitOptions`. */
  key?: string
  /** Default: the selection stays. */
  selection?: readonly string[]
}

/** The committed document. */
export const getDocument = (state: EditorState): LabelDocument => state.history.present.document
/** The document as it is drawn, including an unfinished gesture. */
export const getShownDocument = (state: EditorState): LabelDocument =>
  state.live?.document ?? getDocument(state)
export const getSelection = (state: EditorState): readonly string[] =>
  state.history.present.selection

function isSameCanvas(a: LabelDocument, b: LabelDocument): boolean {
  const [from, to] = [getCanvasSize(a.label), getCanvasSize(b.label)]
  return from.width === to.width && from.height === to.height
}

export class EditorStore {
  #state: EditorState
  #insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  readonly #listeners = new Set<() => void>()
  readonly #options: EditorStoreOptions
  readonly #now: () => number

  /** Of the last preview asked for. */
  #previewId = 0
  /** While an action is previewed: the document with its edits so far. */
  #collected: LabelDocument | null = null

  /** At first small labels are not blown up to the whole canvas. */
  #isFillingCanvas = false

  constructor(options: EditorStoreOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#state = {
      history: createHistory(options.document),
      live: null,
      marquee: null,
      hoveredId: null,
      editingId: null,
      view: { scale: SCALE_100, x: 0, y: 0 },
      canvasSize: { width: 0, height: 0 },
      autoFit: true,
      showGrid: options.showGrid ?? true,
      preview: false,
      multiSelect: false,
      resize: null,
      resourceVersion: 0,
    }
  }

  readonly getState = (): EditorState => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  get document(): LabelDocument {
    return getDocument(this.#state)
  }

  get selection(): readonly string[] {
    return getSelection(this.#state)
  }

  get selectedElements(): LabelElement[] {
    return this.document.elements.filter((element) => this.selection.includes(element.id))
  }

  // Document

  /** Every change by the user goes through here. */
  edit(update: (document: LabelDocument) => LabelDocument, options: EditOptions = {}): void {
    if (this.#collected) {
      this.#collected = update(this.#collected)
      return
    }
    this.#endPreview()
    const document = this.#options.reflow(update(this.document))
    const existing = new Set(document.elements.map((element) => element.id))
    const selection = (options.selection ?? this.selection).filter((id) => existing.has(id))
    this.#setHistory(
      commit(this.#state.history, { document, selection }, { key: options.key, now: this.#now() }),
    )
  }

  /** Sets properties of elements. Typing into one field of the same elements is one step. */
  patch(ids: readonly string[], patch: ElementPatch, options: { join?: boolean } = {}): void {
    const key = options.join ? `${Object.keys(patch).join()}:${ids.join()}` : undefined
    this.edit((document) => patchElements(document, ids, patch), { key })
  }

  /**
   * Changes size, shape or orientation. The content is scaled to the new size at first;
   * `setContentScaled` changes that afterwards. Several changes in a row start from the same
   * content, so going back and forth does not make it smaller and smaller.
   */
  resizeLabel(changes: Partial<LabelDefinition>): void {
    const { resize } = this.#state
    const isContinued = resize !== null && resize.result === this.document
    const base = isContinued ? resize.base : this.document
    const scaled = isContinued ? resize.scaled : true
    const label = { ...this.document.label, ...changes }
    this.edit(() => setLabel(base, label, { scaleContent: scaled }))
    if (this.#collected) return
    this.#set({ resize: { base, result: this.document, scaled } })
  }

  setContentScaled(scaled: boolean): void {
    const { resize } = this.#state
    if (!resize || resize.result !== this.document) return
    const { label } = resize.result
    const document = setLabel(resize.base, label, { scaleContent: scaled })
    if (this.#collected) {
      this.#collected = document
      return
    }
    this.#endPreview()
    this.#setHistory(amend(this.#state.history, this.#options.reflow(document)))
    this.#set({ resize: { ...resize, result: this.document, scaled } })
  }

  /** Shows a document from the server, as a step that can be undone. Does not save. */
  replaceDocument(document: LabelDocument): void {
    this.cancelGesture()
    const history = commit(
      this.#state.history,
      { document: this.#options.reflow(document), selection: [] },
      { now: this.#now() },
    )
    this.#set({ history, editingId: null })
    this.#loadResources()
    this.#refit()
  }

  undo(): void {
    this.cancelGesture()
    this.#setHistory(undo(this.#state.history))
    this.#set({ editingId: null })
  }

  redo(): void {
    this.cancelGesture()
    this.#setHistory(redo(this.#state.history))
    this.#set({ editingId: null })
  }

  /** Ends typing: what comes next is a new step. */
  seal(): void {
    this.#set({ history: seal(this.#state.history) })
  }

  /** Loads what the document needs to be drawn, e.g. right after opening. */
  loadResources(): void {
    this.#loadResources()
  }

  #setHistory(history: History): void {
    const previous = this.document
    if (history === this.#state.history) return
    this.#set({ history })
    if (this.document === previous) return
    if (!isSameDocument(previous, this.document)) this.#options.onChange(this.document)
    this.#loadResources()
    if (!isSameCanvas(previous, this.document)) this.#refit()
  }

  #loadResources(): void {
    const loading = this.#options.load(this.document)
    if (!loading) return
    const finish = () => {
      // Boxes measured with a fallback font are corrected now.
      const { history } = this.#state
      const document = this.#options.reflow(this.document)
      const isChanged = !isSameDocument(document, this.document)
      this.#set({
        history: isChanged ? amend(history, document) : history,
        resourceVersion: this.#state.resourceVersion + 1,
      })
      if (!isChanged) return
      this.#options.onChange(document)
      this.#refit()
    }
    // Without the font a fallback is shown, which is better than nothing.
    loading.then(finish, finish)
  }

  // Selection

  /** Exactly these; `pickElement` tells what a click on an element has to select. */
  select(ids: readonly string[]): void {
    this.#endPreview()
    this.#set({ history: select(this.#state.history, ids) })
  }

  /** With its group, see `togglePicked`. */
  toggleSelected(id: string): void {
    this.select(togglePicked(this.document, this.selection, id))
  }

  selectAll(): void {
    const selectable = this.document.elements.filter(
      (element) => !element.hidden && !element.locked,
    )
    const ids = selectable.map((element) => element.id)
    this.select(expandGroups(this.document, ids))
  }

  hover(hoveredId: string | null): void {
    if (hoveredId !== this.#state.hoveredId) this.#set({ hoveredId })
  }

  setMultiSelect(multiSelect: boolean): void {
    this.#set({ multiSelect })
  }

  // Gestures

  showGesture(live: LiveState): void {
    this.#set({ live: { ...live, document: this.#options.reflow(live.document) } })
  }

  /** Makes what is shown a single step, unless the document has changed since: that would be lost. */
  commitGesture(): void {
    const { live } = this.#state
    if (!live) return
    this.#set({ live: null })
    if (live.base === this.document) this.edit(() => live.document)
  }

  cancelGesture(): void {
    this.#endPreview()
    if (this.#state.live || this.#state.marquee) this.#set({ live: null, marquee: null })
  }

  /**
   * Shows what an action would do, without doing it. The action is the one that would run on a click:
   * while it runs, `edit` only collects the changes. It must not do anything but edit. It appears as
   * soon as its fonts are there, because a fallback font has other widths. Only the last one asked for
   * appears. `null` ends it, and so do edits and another selection.
   */
  preview(action: (() => void) | null): void {
    this.#endPreview()
    if (!action) return
    const id = this.#previewId
    const show = () => {
      const base = this.document
      const document = this.#options.reflow(this.#collect(action))
      if (isSameDocument(document, base)) return
      this.#set({ live: { base, document, guides: [], kind: 'style' } })
      if (!isSameCanvas(document, base)) this.#refit()
    }
    const document = this.#collect(action)
    const loading = this.#options.load(document)
    if (!loading) return show()
    const showLoaded = () => {
      if (id !== this.#previewId) return
      // A font that cannot be loaded is not shown, unless the label has the same problem already.
      if (this.#options.load(document) && !this.#options.load(this.document)) return
      show()
    }
    loading.then(showLoaded, showLoaded)
  }

  #endPreview(): void {
    this.#previewId++
    const { live } = this.#state
    if (live?.kind !== 'style') return
    this.#set({ live: null })
    if (!isSameCanvas(live.document, this.document)) this.#refit()
  }

  /** The document as `action` would leave it. */
  #collect(action: () => void): LabelDocument {
    this.#collected = this.document
    try {
      action()
      return this.#collected
    } finally {
      this.#collected = null
    }
  }

  setMarquee(marquee: Rect | null): void {
    this.#set({ marquee })
  }

  startEditing(id: string): void {
    const element = getElement(this.document, id)
    if (element?.type !== 'text' || element.locked || element.hidden) return
    this.select([id])
    this.seal()
    this.#set({ editingId: id, preview: false })
  }

  /** Text elements left empty are removed. */
  finishEditing(): void {
    const { editingId } = this.#state
    if (editingId === null) return
    this.#set({ editingId: null })
    this.seal()
    const element = getElement(this.document, editingId)
    if (element?.type !== 'text' || element.content.trim() !== '') return
    this.edit((document) => ({
      ...document,
      elements: document.elements.filter(({ id }) => id !== editingId),
    }))
  }

  // View

  setCanvasSize(canvasSize: Size, insets: Insets): void {
    this.#insets = insets
    this.#set({ canvasSize })
    if (this.#state.autoFit) this.#refit()
    else this.#setView(this.#state.view)
  }

  /** As large as possible, also after the canvas changes its size. */
  zoomToFit(): void {
    this.#isFillingCanvas = true
    this.#set({ autoFit: true })
    this.#refit()
  }

  /** Without a point the middle of the canvas stays in place. */
  zoomTo(scale: number, point?: Point): void {
    const { view, canvasSize } = this.#state
    const center = { x: canvasSize.width / 2, y: canvasSize.height / 2 }
    this.#setView(zoomAt(view, scale, point ?? center))
    this.#set({ autoFit: false })
  }

  zoomStep(direction: 1 | -1): void {
    this.zoomTo(getNextScale(this.#state.view.scale, direction))
  }

  scrollBy(dx: number, dy: number): void {
    const { view } = this.#state
    this.#setView({ ...view, x: view.x + dx, y: view.y + dy })
    this.#set({ autoFit: false })
  }

  setShowGrid(showGrid: boolean): void {
    this.#set({ showGrid })
  }

  setPreview(preview: boolean): void {
    if (preview) this.finishEditing()
    this.#set({ preview })
  }

  #setView(view: View): void {
    const label = getCanvasSize(getShownDocument(this.#state).label)
    this.#set({ view: clampView(view, label, this.#state.canvasSize) })
  }

  #refit(): void {
    const { canvasSize, autoFit, view } = this.#state
    if (canvasSize.width === 0) return
    if (!autoFit) return this.#setView(view)
    const label = getCanvasSize(getShownDocument(this.#state).label)
    const maxScale = this.#isFillingCanvas ? undefined : getInitialMaxScale(label)
    this.#set({ view: fitView(label, canvasSize, this.#insets, maxScale) })
  }

  #set(changes: Partial<EditorState>): void {
    const keys = Object.keys(changes) as (keyof EditorState)[]
    if (keys.every((key) => Object.is(changes[key], this.#state[key]))) return
    this.#state = { ...this.#state, ...changes }
    for (const listener of this.#listeners) listener()
  }
}
