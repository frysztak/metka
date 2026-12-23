/** What toolbars, menus and shortcuts do. They take the store, so they work outside React too. */
import { toast } from 'sonner'
import {
  addElements,
  alignElements,
  duplicateElements,
  type ElementPatch,
  type ElementType,
  getCanvasSize,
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
  setElementRect,
} from '@/lib/label'
import { createLocalizedElement } from '@/lib/label/names'
import { canvasMeasurer, imageElementFromFile, reflowDocument } from '@/lib/label/render'
import { m } from '@/paraglide/messages'
import { alignToEachOther, distributeElements } from './model/arrange'
import type { EditorStore } from './model/store'
import { followTextHeight } from './model/text-box'

/** New elements that would cover another one of the same kind exactly are moved by this. */
const CASCADE = 2

function cascade(document: LabelDocument, element: LabelElement): LabelElement {
  const canvas = getCanvasSize(document.label)
  let { x, y } = element
  const isTaken = () =>
    document.elements.some(
      (other) =>
        other.type === element.type && Math.abs(other.x - x) < 0.5 && Math.abs(other.y - y) < 0.5,
    )
  while (isTaken() && x + CASCADE < canvas.width && y + CASCADE < canvas.height) {
    x = roundMm(x + CASCADE)
    y = roundMm(y + CASCADE)
  }
  return { ...element, x, y }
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
  store.edit(
    (document) =>
      followTextHeight(document, patchElements(document, ids, patch), ids, canvasMeasurer),
    { key },
  )
}

/** For the position and size fields. */
export function setRect(store: EditorStore, element: LabelElement, changes: Partial<Rect>): void {
  const { x, y, width, height } = element
  store.edit((document) => {
    const next = setElementRect(document, element.id, { x, y, width, height, ...changes })
    const isWidthOnly = changes.width !== undefined && changes.height === undefined
    return isWidthOnly ? followTextHeight(document, next, [element.id], canvasMeasurer) : next
  })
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
