import {
  expandGroups,
  getElement,
  getElementsInRect,
  hitTest,
  isPointInBox,
  isTextLike,
  type LabelElement,
  pickElement,
  type Point,
} from '@/lib/label'
import { canvasMeasurer } from '@/lib/label/render'
import {
  applyGesture,
  type Gesture,
  getHandleAt,
  getHandleCursor,
  type Modifiers,
  rebaseGesture,
} from '../model/gestures'
import type { EditorStore } from '../model/store'
import { followTextHeight } from '../model/text-box'
import { getGridStep, getRect, toLabelPoint } from '../model/viewport'
import { getFocusKind, isApplePlatform } from '../shortcuts'

export interface ControllerOptions {
  /** An element was double-clicked, or a text element has been added. */
  onEdit: (element: LabelElement) => void
  onTouchChange: (isTouch: boolean) => void
}

type Mode =
  | { kind: 'idle' }
  /** Pressed, but not moved far enough to be a drag. */
  | {
      kind: 'press'
      start: Point
      hit: LabelElement | null
      /** What a click selects. */
      clickIds: readonly string[]
      /** What a drag moves. */
      dragIds: readonly string[]
      wasSelected: boolean
      isAdditive: boolean
    }
  | { kind: 'gesture'; gesture: Gesture }
  | { kind: 'marquee'; start: Point; selection: readonly string[] }
  | { kind: 'pan'; last: Point; pointerId: number }
  | { kind: 'pinch'; distance: number; middle: Point }

const DRAG_DISTANCE = { mouse: 3, touch: 8 } as const
/** Radius of a handle's target; 22 makes it 44 px wide for fingers. */
const HANDLE_RADIUS = { mouse: 7, touch: 22 } as const
const HIT_TOLERANCE = { mouse: 3, touch: 10 } as const
const SNAP_DISTANCE = 6
const DOUBLE_TAP_MS = 400

const getMiddle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const getDistance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Turns mouse, touch, pen and wheel input on the canvas into changes of the store. */
export class CanvasController {
  #mode: Mode = { kind: 'idle' }
  /** Pressed pointers, in pixels of the canvas. */
  readonly #pointers = new Map<number, Point>()
  #last: Point = { x: 0, y: 0 }
  #lastPointerId = -1
  /** The next context menu is opened with the keyboard, so the mouse says nothing about it. */
  #isMenuKey = false
  #modifiers: Modifiers = { shift: false, free: false }
  #isSpaceDown = false
  /** The focus was last moved with the keyboard. */
  #isTabbing = false
  #kind: 'mouse' | 'touch' = 'mouse'
  #lastTap: { id: string; at: number } | null = null
  readonly #store: EditorStore
  readonly #root: HTMLElement
  readonly #options: ControllerOptions
  readonly #abort = new AbortController()

  constructor(store: EditorStore, root: HTMLElement, options: ControllerOptions) {
    this.#store = store
    this.#root = root
    this.#options = options
    const { signal } = this.#abort
    root.addEventListener('pointerdown', this.#onPointerDown, { signal })
    root.addEventListener('pointermove', this.#onPointerMove, { signal })
    root.addEventListener('pointerup', this.#onPointerUp, { signal })
    root.addEventListener('pointercancel', this.#onPointerCancel, { signal })
    root.addEventListener('pointerleave', () => store.hover(null), { signal })
    // Not passive: the browser would zoom the page.
    root.addEventListener('wheel', this.#onWheel, { signal, passive: false })
    window.addEventListener('keydown', this.#onKey, { signal })
    window.addEventListener('pointerdown', () => this.#setTabbing(false), { signal, capture: true })
    window.addEventListener('keyup', this.#onKey, { signal })
    window.addEventListener('blur', this.#onBlur, { signal })
    signal.addEventListener('abort', store.subscribe(this.#followDocument))
  }

  destroy(): void {
    this.#abort.abort()
    this.#store.cancelGesture()
  }

  get isBusy(): boolean {
    return this.#mode.kind !== 'idle'
  }

  /** Drops an unfinished gesture. */
  cancel(): void {
    this.#store.cancelGesture()
    this.#mode = { kind: 'idle' }
    this.#updateCursor()
  }

  /**
   * Before a context menu opens: selects what is under it, locked elements included. Opened with the
   * keyboard it is about the selection.
   */
  selectForMenu(): void {
    this.cancel()
    if (this.#isMenuKey) return
    const { elements } = this.#store.document
    const point = this.#toLabel(this.#last)
    const tolerance = HIT_TOLERANCE[this.#kind] / this.#scale
    const isOnSelection = this.#store.selectedElements.some((element) =>
      isPointInBox(element, point, tolerance),
    )
    if (isOnSelection) return
    const hit =
      hitTest(elements, point, { tolerance }) ??
      hitTest(elements, point, { tolerance, includeLocked: true })
    this.#store.select(hit ? this.#pick(hit) : [])
  }

  #pick(hit: LabelElement): string[] {
    return pickElement(this.#store.document, this.#store.selection, hit.id)
  }

  get #scale(): number {
    return this.#store.getState().view.scale
  }

  #toLabel(point: Point): Point {
    return toLabelPoint(this.#store.getState().view, point)
  }

  #getPoint(event: MouseEvent): Point {
    const { left, top } = this.#root.getBoundingClientRect()
    return { x: event.clientX - left, y: event.clientY - top }
  }

  #readModifiers(event: PointerEvent | KeyboardEvent): void {
    this.#modifiers = { shift: event.shiftKey, free: event.ctrlKey || event.metaKey }
  }

  readonly #onPointerDown = (event: PointerEvent): void => {
    // The field for editing text in place lies on the canvas.
    if (event.target instanceof HTMLTextAreaElement) return
    const kind = event.pointerType === 'touch' ? 'touch' : 'mouse'
    if (kind !== this.#kind) {
      this.#kind = kind
      this.#options.onTouchChange(kind === 'touch')
    }
    this.#root.focus({ preventScroll: true })
    const point = this.#getPoint(event)
    this.#last = point
    this.#lastPointerId = event.pointerId
    this.#isMenuKey = false
    this.#readModifiers(event)
    const isMenuClick = event.button === 2 || (isApplePlatform() && event.ctrlKey)
    if (isMenuClick) return this.selectForMenu()

    this.#pointers.set(event.pointerId, point)
    this.#root.setPointerCapture(event.pointerId)
    if (this.#pointers.size > 1) return this.#startPinch()
    if (event.button === 1 || this.#isSpaceDown) {
      event.preventDefault()
      this.#mode = { kind: 'pan', last: point, pointerId: event.pointerId }
      this.#updateCursor()
      return
    }
    this.#mode = this.#press(point, event.shiftKey || event.ctrlKey || event.metaKey)
  }

  #press(point: Point, hasModifier: boolean): Mode {
    const store = this.#store
    const start = this.#toLabel(point)
    const { selectedElements } = store
    const [single] = selectedElements
    if (single && selectedElements.length === 1 && !single.locked && !single.hidden) {
      const handle = getHandleAt(single, start, this.#scale, HANDLE_RADIUS[this.#kind])
      if (handle) {
        const base = store.document
        const common = { base, id: single.id, start }
        const gesture: Gesture =
          handle === 'rotate'
            ? { kind: 'rotate', ...common }
            : { kind: 'resize', handle, ...common }
        return { kind: 'gesture', gesture }
      }
    }

    const tolerance = HIT_TOLERANCE[this.#kind] / this.#scale
    const hit = hitTest(store.document.elements, start, { tolerance })
    const isAdditive = hasModifier || store.getState().multiSelect
    // Before the selection changes: the click must not go on from a group to the element in it.
    const clickIds = hit ? this.#pick(hit) : []
    const wasSelected = hit !== null && store.selection.includes(hit.id)
    if (hit && !wasSelected && isAdditive) store.toggleSelected(hit.id)
    // A selected element can be dragged even where another one covers it.
    const isOnSelection = selectedElements.some(
      (element) => !element.locked && !element.hidden && isPointInBox(element, start, tolerance),
    )
    if (hit && !wasSelected && !isAdditive && !isOnSelection) store.select(clickIds)
    return {
      kind: 'press',
      start: point,
      hit,
      clickIds,
      dragIds: isOnSelection || hit ? store.selection : [],
      wasSelected,
      isAdditive,
    }
  }

  #startPinch(): void {
    const [a, b] = [...this.#pointers.values()]
    if (!a || !b) return
    this.#store.cancelGesture()
    this.#mode = {
      kind: 'pinch',
      distance: Math.max(1, getDistance(a, b)),
      middle: getMiddle(a, b),
    }
  }

  readonly #onPointerMove = (event: PointerEvent): void => {
    if (event.target instanceof HTMLTextAreaElement) return
    const point = this.#getPoint(event)
    this.#readModifiers(event)
    if (this.#pointers.has(event.pointerId)) this.#pointers.set(event.pointerId, point)
    this.#last = point
    this.#lastPointerId = event.pointerId
    this.#drag(point)
  }

  #drag(point: Point): void {
    const store = this.#store
    const mode = this.#mode
    switch (mode.kind) {
      case 'idle':
        return this.#hover()
      case 'press': {
        if (getDistance(mode.start, point) < DRAG_DISTANCE[this.#kind]) return
        const start = this.#toLabel(mode.start)
        if (mode.dragIds.length > 0) {
          const gesture: Gesture = { kind: 'move', base: store.document, ids: mode.dragIds, start }
          this.#mode = { kind: 'gesture', gesture }
        } else if (this.#kind === 'touch') {
          this.#mode = { kind: 'pan', last: mode.start, pointerId: this.#lastPointerId }
        } else {
          const selection = mode.isAdditive ? store.selection : []
          this.#mode = { kind: 'marquee', start, selection }
        }
        this.#updateCursor()
        return this.#drag(point)
      }
      case 'gesture':
        return this.#updateGesture(mode.gesture, point)
      case 'marquee': {
        const marquee = getRect(mode.start, this.#toLabel(point))
        store.setMarquee(marquee)
        const touched = getElementsInRect(store.document.elements, marquee).map(({ id }) => id)
        const ids = expandGroups(store.document, touched)
        return store.select([...new Set([...mode.selection, ...ids])])
      }
      case 'pan':
        if (this.#lastPointerId !== mode.pointerId) return undefined
        store.scrollBy(point.x - mode.last.x, point.y - mode.last.y)
        this.#mode = { ...mode, last: point }
        return undefined
      case 'pinch': {
        const [a, b] = [...this.#pointers.values()]
        if (!a || !b) return undefined
        const middle = getMiddle(a, b)
        const distance = Math.max(1, getDistance(a, b))
        store.zoomTo((this.#scale * distance) / mode.distance, mode.middle)
        store.scrollBy(middle.x - mode.middle.x, middle.y - mode.middle.y)
        this.#mode = { kind: 'pinch', distance, middle }
        return undefined
      }
    }
  }

  #updateGesture(gesture: Gesture, point: Point): void {
    const { showGrid } = this.#store.getState()
    const result = applyGesture(gesture, this.#toLabel(point), this.#modifiers, {
      threshold: SNAP_DISTANCE / this.#scale,
      grid: showGrid ? getGridStep(this.#scale) : undefined,
    })
    let { document } = result
    const isEdge = gesture.kind === 'resize' && (gesture.handle === 'e' || gesture.handle === 'w')
    if (isEdge) document = followTextHeight(gesture.base, document, [gesture.id], canvasMeasurer)
    this.#store.showGesture({
      base: gesture.base,
      document,
      guides: result.guides,
      kind: gesture.kind,
    })
  }

  /** The document can change during a drag, e.g. when a dropped picture has been decoded. */
  readonly #followDocument = (): void => {
    if (this.#mode.kind !== 'gesture') return
    const { document } = this.#store
    if (this.#mode.gesture.base === document) return
    const gesture = rebaseGesture(this.#mode.gesture, document)
    if (!gesture) return this.cancel()
    this.#mode = { kind: 'gesture', gesture }
    this.#updateGesture(gesture, this.#last)
  }

  /** After a finger has been lifted from a pinch, the others go on. */
  #continuePinch(): void {
    if (this.#pointers.size > 1) return this.#startPinch()
    const [rest] = this.#pointers
    this.#mode = rest ? { kind: 'pan', pointerId: rest[0], last: rest[1] } : { kind: 'idle' }
  }

  readonly #onPointerUp = (event: PointerEvent): void => {
    if (!this.#pointers.delete(event.pointerId)) return
    const mode = this.#mode
    if (mode.kind === 'pinch') return this.#continuePinch()
    this.#mode = { kind: 'idle' }
    if (mode.kind === 'gesture') this.#store.commitGesture()
    if (mode.kind === 'marquee') this.#store.setMarquee(null)
    if (mode.kind === 'press') this.#click(mode)
    this.#updateCursor()
  }

  #click({ hit, clickIds, wasSelected, isAdditive }: Extract<Mode, { kind: 'press' }>): void {
    if (isAdditive) {
      if (hit && wasSelected) this.#store.toggleSelected(hit.id)
      return
    }
    this.#store.select(clickIds)
    const now = performance.now()
    const isDouble = hit?.id === this.#lastTap?.id && now - (this.#lastTap?.at ?? 0) < DOUBLE_TAP_MS
    this.#lastTap = hit && !isDouble ? { id: hit.id, at: now } : null
    if (hit && isDouble) this.#options.onEdit(hit)
  }

  readonly #onPointerCancel = (event: PointerEvent): void => {
    this.#pointers.delete(event.pointerId)
    if (this.#pointers.size === 0) this.cancel()
    else if (this.#mode.kind === 'pinch') this.#continuePinch()
  }

  readonly #onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    const [dx, dy] = [event.deltaX * unit, event.deltaY * unit]
    if (event.ctrlKey || event.metaKey) {
      // A mouse wheel reports large steps, pinching on a touchpad many small ones.
      const factor = Math.exp(-Math.min(Math.max(dy, -20), 20) * 0.01)
      this.#store.zoomTo(this.#scale * factor, this.#getPoint(event))
    } else if (event.shiftKey && dx === 0) {
      this.#store.scrollBy(-dy, 0)
    } else {
      this.#store.scrollBy(-dx, -dy)
    }
  }

  readonly #onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Tab') this.#setTabbing(true)
    if (event.type === 'keydown') {
      this.#isMenuKey = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
    }
    if (event.code === 'Space' && this.#canPan(event.target)) {
      event.preventDefault()
      this.#isSpaceDown = event.type === 'keydown'
      this.#updateCursor()
    }
    if (this.#mode.kind !== 'gesture') return
    // Shift and Ctrl take effect without moving the pointer.
    this.#readModifiers(event)
    this.#drag(this.#last)
  }

  /** Space belongs to a button reached with the keyboard, but not to one that was just clicked. */
  #canPan(target: EventTarget | null): boolean {
    const focus = getFocusKind(target)
    if (focus !== 'button') return focus === 'free'
    return !this.#isTabbing && this.#root.matches(':hover')
  }

  /** `:focus-visible` also applies after a click, once any key has been pressed. */
  #setTabbing(isTabbing: boolean): void {
    this.#isTabbing = isTabbing
    this.#root.toggleAttribute('data-keyboard', isTabbing)
  }

  readonly #onBlur = (): void => {
    this.#isSpaceDown = false
    this.#updateCursor()
  }

  #hover(): void {
    if (this.#kind === 'touch') return
    const point = this.#toLabel(this.#last)
    const hit = hitTest(this.#store.document.elements, point, {
      tolerance: HIT_TOLERANCE.mouse / this.#scale,
    })
    this.#store.hover(hit?.id ?? null)
    this.#updateCursor()
  }

  #updateCursor(): void {
    this.#root.style.cursor = this.#getCursor()
  }

  #getCursor(): string {
    const mode = this.#mode
    if (mode.kind === 'pan') return 'grabbing'
    if (this.#isSpaceDown) return 'grab'
    const store = this.#store
    if (mode.kind === 'gesture') {
      const { gesture } = mode
      if (gesture.kind === 'move') return 'move'
      if (gesture.kind === 'rotate') return 'grabbing'
      return getHandleCursor(gesture.handle, getElement(gesture.base, gesture.id)?.rotation ?? 0)
    }
    if (mode.kind === 'marquee') return 'crosshair'
    const point = this.#toLabel(this.#last)
    const [single, ...others] = store.selectedElements
    if (single && others.length === 0 && !single.locked && !single.hidden) {
      const handle = getHandleAt(single, point, this.#scale, HANDLE_RADIUS.mouse)
      if (handle) return getHandleCursor(handle, single.rotation)
    }
    const { hoveredId } = store.getState()
    if (hoveredId === null) return 'default'
    const hovered = getElement(store.document, hoveredId)
    const isEditable = hovered && isTextLike(hovered) && store.selection.includes(hovered.id)
    return isEditable && store.getState().editingId === hovered.id ? 'text' : 'move'
  }
}
