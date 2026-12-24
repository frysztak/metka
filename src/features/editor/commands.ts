/** What toolbars, menus and shortcuts do. They take the store, so they work outside React too. */
import { toast } from 'sonner'
import {
  addElements,
  alignElements,
  duplicateElements,
  type ElementPatch,
  type ElementType,
  getBounds,
  getCanvasSize,
  getCenter,
  getElement,
  getUnionBounds,
  type LabelAlignment,
  type LabelDocument,
  type LabelElement,
  LIMITS,
  moveElements,
  patchElements,
  placeInCenter,
  type Point,
  type Rect,
  removeElements,
  reorderElements,
  type ReorderTarget,
  rotateElementsBy,
  roundMm,
  RANGES,
  setElementRect,
} from '@/lib/label'
import { createLocalizedElement } from '@/lib/label/names'
import { canvasMeasurer, imageElementFromFile, reflowDocument } from '@/lib/label/render'
import { m } from '@/paraglide/messages'
import { alignToEachOther, distributeElements } from './model/arrange'
import type { EditorStore } from './model/store'
import { followTextHeight } from './model/text-box'

/** How far new elements are moved to not lie exactly on another one. The smaller, the more fit. */
const CASCADE_STEPS = [2, 1, 0.5]

/** Hardly distinguishable places. */
const isNear = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.49 && Math.abs(a.y - b.y) < 0.49

/** Places for something of length `size`, from `start` in steps and at most `margin` to the edge. */
function getPlaces(start: number, size: number, length: number, margin: number, step: number) {
  // Something too long has to cover the whole length.
  const [a, b] = [margin, length - margin - size]
  const [min, max] = [Math.min(a, b), Math.max(a, b)]
  const count = Math.ceil(length / step)
  return Array.from({ length: 2 * count + 1 }, (_, index) =>
    roundMm(start + (index - count) * step),
  )
    .filter((at) => at === start || (at >= min && at <= max))
    .map((at) => ({ at, steps: Math.round((at - start) / step) }))
}

function cascade(document: LabelDocument, element: LabelElement): LabelElement {
  const canvas = getCanvasSize(document.label)
  const { width, height } = element
  // Of any type: in the middle of the label they differ in size, but not in their centre. A frame or
  // background is meant to have something on it.
  const others = document.elements.filter(
    (other) =>
      !other.hidden && (other.width < canvas.width * 0.9 || other.height < canvas.height * 0.9),
  )
  const isFree = ({ x, y }: Point) => {
    const placed = { ...element, x, y }
    return !others.some(
      (other) => isNear(getCenter(other), getCenter(placed)) || isNear(other, placed),
    )
  }
  if (isFree(element)) return element
  for (const margin of new Set([document.label.safeMargin, 0])) {
    for (const step of CASCADE_STEPS) {
      const ys = getPlaces(element.y, height, canvas.height, margin, step)
      const places = getPlaces(element.x, width, canvas.width, margin, step).flatMap((x) =>
        ys.map((y) => ({
          x: x.at,
          y: y.at,
          // Diagonally down to the right first, then whatever is close.
          order: x.steps === y.steps && x.steps > 0 ? x.steps - 1000 : Math.hypot(x.steps, y.steps),
        })),
      )
      const free = places.toSorted((a, b) => a.order - b.order).find(isFree)
      if (free) return { ...element, x: free.x, y: free.y }
    }
  }
  return element
}

/** Tells the user if the server would not take a document of this size. Text alone never is. */
function hasRoom(elements: readonly LabelElement[]): boolean {
  const isWithPictures = elements.some((element) => element.type === 'image')
  // Some room is left for the label itself and for later edits.
  if (!isWithPictures || JSON.stringify(elements).length <= LIMITS.documentLength * 0.98) {
    return true
  }
  toast.error(m.editor_limit_size())
  return false
}

/** Adds on top and selects. Returns whether there was room. */
export function insertElements(store: EditorStore, elements: readonly LabelElement[]): boolean {
  const { document } = store
  if (document.elements.length + elements.length > LIMITS.elements) {
    toast.error(m.editor_limit_elements({ count: LIMITS.elements }))
    return false
  }
  if (!hasRoom([...document.elements, ...elements])) return false
  store.edit((current) => addElements(current, ...elements), {
    selection: elements.map((element) => element.id),
  })
  return true
}

export function duplicateSelected(store: EditorStore): void {
  if (store.selection.length === 0) return
  const { document, newIds } = duplicateElements(store.document, store.selection)
  if (newIds.length === 0) {
    toast.error(m.editor_limit_elements({ count: LIMITS.elements }))
    return
  }
  insertElements(
    store,
    document.elements.filter((element) => newIds.includes(element.id)),
  )
}

/** Puts an element in the middle, or at the end of a tape that grows with its content. */
function place(document: LabelDocument, element: LabelElement): LabelElement {
  // Measured first, because the size of text depends on its content.
  const [measured = element] = reflowDocument({ ...document, elements: [element] }).elements
  const placed = placeInCenter(document.label, measured)
  const { label } = document
  if (label.shape !== 'tape' || !label.autoLength || label.orientation !== 'landscape') {
    return cascade(document, placed)
  }
  const occupied = getUnionBounds(document.elements.filter((other) => !other.hidden))
  return { ...placed, x: occupied ? roundMm(occupied.x + occupied.width + 2) : label.safeMargin }
}

export function addElement(store: EditorStore, element: LabelElement): boolean {
  return insertElements(store, [place(store.document, element)])
}

/** For all types except pictures and icons, which have to be chosen first. */
export function addElementOfType(
  store: EditorStore,
  type: Exclude<ElementType, 'image' | 'icon'>,
): boolean {
  return addElement(store, createLocalizedElement(type))
}

/** `center` in mm: where to put the picture, e.g. where it was dropped. */
export async function addImageFiles(
  store: EditorStore,
  files: readonly Blob[],
  center?: Point,
): Promise<void> {
  const results = await Promise.allSettled(
    files.map((file) => imageElementFromFile(file, store.document.label)),
  )
  for (const result of results) {
    if (result.status === 'rejected') {
      toast.error(m.editor_image_failed())
    } else if (center) {
      const { width, height } = result.value
      const position = { x: roundMm(center.x - width / 2), y: roundMm(center.y - height / 2) }
      insertElements(store, [{ ...result.value, ...position }])
    } else {
      addElement(store, result.value)
    }
  }
}

export async function replaceImage(store: EditorStore, id: string, file: Blob): Promise<void> {
  try {
    const { src } = await imageElementFromFile(file, store.document.label)
    if (hasRoom(patchElements(store.document, id, { src }).elements)) store.patch([id], { src })
  } catch {
    toast.error(m.editor_image_failed())
  }
}

/** Changes text or its style; the box follows. */
export function patchText(
  store: EditorStore,
  ids: readonly string[],
  patch: ElementPatch,
  options: { join?: boolean } = {},
): void {
  const key = options.join ? `${Object.keys(patch).join()}:${ids.join()}` : undefined
  store.edit((document) => getPatchedText(document, ids, patch), { key })
}

const getPatchedText = (document: LabelDocument, ids: readonly string[], patch: ElementPatch) =>
  followTextHeight(document, patchElements(document, ids, patch), ids, canvasMeasurer)

/** Shows on the canvas what `patchText` would do, without saving it. `null` ends that. */
export function previewText(
  store: EditorStore,
  ids: readonly string[],
  patch: ElementPatch | null,
): void {
  if (!patch) return store.cancelGesture()
  const base = store.document
  store.showGesture({
    base,
    document: getPatchedText(base, ids, patch),
    guides: [],
    kind: 'style',
  })
}

/** Sets the box itself, before its rotation. */
export function setRect(store: EditorStore, element: LabelElement, changes: Partial<Rect>): void {
  const { x, y, width, height } = element
  store.edit((document) => {
    const next = setElementRect(document, element.id, { x, y, width, height, ...changes })
    const isWidthOnly = changes.width !== undefined && changes.height === undefined
    return isWidthOnly ? followTextHeight(document, next, [element.id], canvasMeasurer) : next
  })
}

/**
 * For the position and size fields. `x` and `y` are the left and top edge of what is seen, like the
 * rulers, alignment and the fields of several elements have it; `width` and `height` are the
 * element's own. A rotated element keeps its edges when its size changes.
 */
export function setVisibleRect(
  store: EditorStore,
  id: string,
  { x, y, ...size }: Partial<Rect>,
): void {
  store.edit((document) => {
    const element = getElement(document, id)
    if (!element) return document
    const { x: left, y: top, width, height } = element
    let next = document
    if (size.width !== undefined || size.height !== undefined) {
      next = setElementRect(document, id, { x: left, y: top, width, height, ...size })
      if (size.height === undefined) next = followTextHeight(document, next, [id], canvasMeasurer)
    }
    const resized = getElement(next, id)
    if (!resized) return document
    const [from, to] = [getBounds(element), getBounds(resized)]
    const isTurned = element.rotation !== 0
    const target = { x: x ?? (isTurned ? from.x : to.x), y: y ?? (isTurned ? from.y : to.y) }
    return setElementRect(next, id, {
      width: resized.width,
      height: resized.height,
      x: roundMm(resized.x + target.x - to.x),
      y: roundMm(resized.y + target.y - to.y),
    })
  })
}

/** Which left (or top) edges `setVisibleRect` can reach: the limits are about the box itself. */
export function getVisibleRange(element: LabelElement, axis: 'x' | 'y') {
  const offset = getBounds(element)[axis] - element[axis]
  const [min, max] = RANGES.position
  return { min: roundMm(min + offset), max: roundMm(max + offset) }
}

export function removeSelected(store: EditorStore): void {
  const removable = store.selectedElements.filter((element) => !element.locked)
  if (removable.length === 0) return
  store.edit((document) =>
    removeElements(
      document,
      removable.map((element) => element.id),
    ),
  )
}

export function rotateSelected(store: EditorStore, degrees = 90): void {
  store.edit((document) => rotateElementsBy(document, store.selection, degrees))
}

export function reorderSelected(store: EditorStore, target: ReorderTarget): void {
  store.edit((document) => reorderElements(document, store.selection, target))
}

/** Locks, or unlocks if everything is locked already. */
export function toggleLocked(store: EditorStore, ids: readonly string[] = store.selection): void {
  const elements = store.document.elements.filter((element) => ids.includes(element.id))
  if (elements.length === 0) return
  store.patch(ids, { locked: !elements.every((element) => element.locked) })
}

export function toggleHidden(store: EditorStore, ids: readonly string[] = store.selection): void {
  const elements = store.document.elements.filter((element) => ids.includes(element.id))
  if (elements.length === 0) return
  store.patch(ids, { hidden: !elements.every((element) => element.hidden) })
}

export function nudgeSelected(store: EditorStore, dx: number, dy: number): void {
  store.edit((document) => moveElements(document, store.selection, dx, dy), {
    key: `nudge:${store.selection.join()}`,
  })
}

export function alignSelected(
  store: EditorStore,
  alignment: LabelAlignment,
  target: 'label' | 'selection',
): void {
  const align = target === 'label' ? alignElements : alignToEachOther
  store.edit((document) => align(document, store.selection, alignment))
}

export function distributeSelected(store: EditorStore, axis: 'x' | 'y'): void {
  store.edit((document) => distributeElements(document, store.selection, axis))
}
