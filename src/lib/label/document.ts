/** Creating and editing documents. Every function returns a new document and leaves its input alone. */
import { createId } from '@/lib/id'
import {
  clampMove,
  getUnionBounds,
  handlePositions,
  type Point,
  type Rect,
  resizeAround,
  type ResizeHandle,
  resizeToPoint,
  roundMm,
} from './geometry'
import { copyElements, getMovableUnits, getUnits, moveUnits, rotateUnits } from './groups'
import { clampBorder, clampElement, clampLabel, clampTo } from './limits'
import {
  type ElementOf,
  type ElementType,
  isTextLike,
  type LabelBorder,
  type LabelDefinition,
  type LabelDocument,
  type LabelElement,
  LIMITS,
  type Orientation,
  RANGES,
  SCHEMA_VERSION,
} from './schema'
import { createLabelDefinition, getCanvasSize, type Size } from './size'

type ElementIds = string | readonly string[]
const toArray = (ids: ElementIds): readonly string[] => (typeof ids === 'string' ? [ids] : ids)
const toSet = (ids: ElementIds): ReadonlySet<string> => new Set(toArray(ids))

export function createDocument(
  size: Parameters<typeof createLabelDefinition>[0],
  elements: LabelElement[] = [],
): LabelDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    label: createLabelDefinition(size),
    border: null,
    elements,
  }
}

const base = {
  name: '',
  x: 0,
  y: 0,
  rotation: 0,
  locked: false,
  hidden: false,
  groupId: null,
} as const
const textStyle = {
  fontFamily: 'geist',
  fontSize: 12,
  fontWeight: 400,
  align: 'left',
  verticalAlign: 'top',
  lineHeight: 1.2,
  letterSpacing: 0,
  invert: false,
  fit: 'hug',
} as const

type ElementDefaults = { [T in ElementType]: () => ElementOf<T> }

const defaults: ElementDefaults = {
  text: () => ({
    ...base,
    ...textStyle,
    id: createId(),
    type: 'text',
    width: 12,
    height: 5.08,
    content: 'Text',
  }),
  date: () => ({
    ...base,
    ...textStyle,
    id: createId(),
    type: 'date',
    width: 25,
    height: 5.08,
    prefix: '',
    suffix: '',
    date: null,
    offsetDays: 0,
    format: 'd-mmm-yyyy',
    locale: 'en',
  }),
  serial: () => ({
    ...base,
    ...textStyle,
    id: createId(),
    type: 'serial',
    width: 10,
    height: 5.08,
    prefix: '',
    suffix: '',
    start: 1,
    step: 1,
    digits: 3,
  }),
  barcode: () => ({
    ...base,
    id: createId(),
    type: 'barcode',
    width: 30,
    height: 10,
    symbology: 'code128',
    value: '12345678',
    showText: true,
  }),
  qr: () => ({
    ...base,
    id: createId(),
    type: 'qr',
    width: 15,
    height: 15,
    value: 'https://example.com',
    errorCorrection: 'M',
  }),
  image: () => ({
    ...base,
    id: createId(),
    type: 'image',
    width: 15,
    height: 15,
    // A white pixel. Use `imageElementFromFile` to create an element from a real picture.
    src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2WQAAAABJRU5ErkJggg==',
    fit: 'contain',
    mode: 'dither',
    threshold: 128,
    invert: false,
  }),
  shape: () => ({
    ...base,
    id: createId(),
    type: 'shape',
    width: 15,
    height: 10,
    shape: 'rect',
    strokeWidth: 0.4,
    fill: 'none',
    cornerRadius: 0,
  }),
  icon: () => ({
    ...base,
    id: createId(),
    type: 'icon',
    width: 10,
    height: 10,
    icon: 'star',
    strokeWidth: 2,
    invert: false,
  }),
  line: () => ({
    ...base,
    id: createId(),
    type: 'line',
    width: 20,
    height: 0.4,
    style: 'solid',
  }),
}

/** An element with default properties at (0, 0). Text defaults are English; pass translated ones. */
export function createElement<T extends ElementType>(
  type: T,
  overrides: Partial<Omit<ElementOf<T>, 'type'>> = {},
): ElementOf<T> {
  const create: () => ElementOf<T> = defaults[type]
  return { ...create(), ...overrides }
}

/** Shrinks the element to the safe area if it is larger and puts it in the middle of the label. */
export function placeInCenter<E extends LabelElement>(label: LabelDefinition, element: E): E {
  const canvas = getCanvasSize(label)
  const maxWidth = Math.max(1, canvas.width - 2 * label.safeMargin)
  const maxHeight = Math.max(1, canvas.height - 2 * label.safeMargin)
  const isFlexible = isTextLike(element) || element.type === 'line'
  const scale = isFlexible ? 1 : Math.min(1, maxWidth / element.width, maxHeight / element.height)
  const width = roundMm(
    element.type === 'line' ? Math.min(element.width, maxWidth) : element.width * scale,
  )
  const height = roundMm(element.height * scale)
  return {
    ...element,
    width,
    height,
    x: roundMm((canvas.width - width) / 2),
    y: roundMm((canvas.height - height) / 2),
  }
}

export function getElement(document: LabelDocument, id: string): LabelElement | undefined {
  return document.elements.find((element) => element.id === id)
}

function isShallowEqual(a: object, b: object): boolean {
  if (a === b) return true
  const [entriesA, entriesB] = [Object.entries(a), new Map(Object.entries(b))]
  return (
    entriesA.length === entriesB.size &&
    entriesA.every(([key, value]) => Object.is(value, entriesB.get(key)))
  )
}

/** Elements are flat objects, so comparing their properties is a full comparison. */
export function isSameElement(a: LabelElement, b: LabelElement): boolean {
  return isShallowEqual(a, b)
}

function isSameBorder(a: LabelBorder | null, b: LabelBorder | null): boolean {
  return a === b || (a !== null && b !== null && isShallowEqual(a, b))
}

export function isSameDocument(a: LabelDocument, b: LabelDocument): boolean {
  if (a === b) return true
  return (
    isShallowEqual(a.label, b.label) &&
    isSameBorder(a.border, b.border) &&
    a.elements.length === b.elements.length &&
    a.elements.every((element, index) => {
      const other = b.elements[index]
      return other !== undefined && isSameElement(element, other)
    })
  )
}

/** Adds on top. Returns the document unchanged when it already holds the maximum number. */
export function addElements(document: LabelDocument, ...added: LabelElement[]): LabelDocument {
  if (document.elements.length + added.length > LIMITS.elements) return document
  return { ...document, elements: [...document.elements, ...added.map(clampElement)] }
}

export function removeElements(document: LabelDocument, ids: ElementIds): LabelDocument {
  const set = toSet(ids)
  return { ...document, elements: document.elements.filter((element) => !set.has(element.id)) }
}

/** Copies are placed on top, slightly offset. `newIds` are in stacking order; select them. */
export function duplicateElements(
  document: LabelDocument,
  ids: ElementIds,
  offset = 2,
): { document: LabelDocument; newIds: string[] } {
  const set = toSet(ids)
  const copies = copyElements(document.elements.filter((element) => set.has(element.id))).map(
    (element) => ({
      ...element,
      x: roundMm(element.x + offset),
      y: roundMm(element.y + offset),
    }),
  )
  const next = addElements(document, ...copies)
  return { document: next, newIds: next === document ? [] : copies.map((copy) => copy.id) }
}

/** Applies `update` to the given elements and keeps the result within the limits. */
export function updateElements(
  document: LabelDocument,
  ids: ElementIds,
  update: (element: LabelElement) => LabelElement,
): LabelDocument {
  const set = toSet(ids)
  return {
    ...document,
    elements: document.elements.map((element) =>
      set.has(element.id) ? clampElement(update(element)) : element,
    ),
  }
}

type AllKeys<T> = T extends unknown ? keyof T : never
type ValueOf<T, K extends PropertyKey> = T extends unknown
  ? K extends keyof T
    ? T[K]
    : never
  : never
/** Any subset of the properties of any element type, except `id` and `type`. */
export type ElementPatch = {
  [K in Exclude<AllKeys<LabelElement>, 'id' | 'type'>]?: ValueOf<LabelElement, K>
}

/**
 * Sets properties. Properties that an element's type does not have are ignored, so one patch can be
 * applied to a mixed selection (e.g. `fontSize` to everything selected).
 */
export function patchElements(
  document: LabelDocument,
  ids: ElementIds,
  patch: ElementPatch,
): LabelDocument {
  return updateElements(document, ids, (element) => {
    const known = Object.entries(patch).filter(
      ([key, value]) => key in element && key !== 'id' && key !== 'type' && value !== undefined,
    )
    return { ...element, ...Object.fromEntries(known) }
  })
}

export type ReorderTarget = 'forward' | 'backward' | 'front' | 'back'

/** Changes the stacking order. Several elements keep their order among themselves. */
export function reorderElements(
  document: LabelDocument,
  ids: ElementIds,
  target: ReorderTarget,
): LabelDocument {
  const set = toSet(ids)
  const isMoved = (element: LabelElement | undefined) =>
    element !== undefined && set.has(element.id)
  if (target === 'front' || target === 'back') {
    const moved = document.elements.filter(isMoved)
    const rest = document.elements.filter((element) => !isMoved(element))
    return { ...document, elements: target === 'front' ? [...rest, ...moved] : [...moved, ...rest] }
  }
  const elements = [...document.elements]
  const step = target === 'forward' ? 1 : -1
  // Start at the end the elements move towards, so they do not jump over each other.
  let index = target === 'forward' ? elements.length - 2 : 1
  for (; index >= 0 && index < elements.length; index -= step) {
    const current = elements[index]
    const neighbour = elements[index + step]
    if (current && neighbour && isMoved(current) && !isMoved(neighbour)) {
      elements[index] = neighbour
      elements[index + step] = current
    }
  }
  return { ...document, elements }
}

/** For drag and drop in the layer list. `index` counts from the bottom, without the moved element. */
export function moveElementToIndex(
  document: LabelDocument,
  id: string,
  index: number,
): LabelDocument {
  const element = getElement(document, id)
  if (!element) return document
  const elements = document.elements.filter((other) => other.id !== id)
  elements.splice(Math.min(Math.max(index, 0), elements.length), 0, element)
  return { ...document, elements }
}

/** Moves elements together; part of the group always stays on the label. Locked ones do not move. */
export function moveElements(
  document: LabelDocument,
  ids: ElementIds,
  dx: number,
  dy: number,
): LabelDocument {
  const set = toSet(ids)
  const movable = document.elements.filter((element) => set.has(element.id) && !element.locked)
  const bounds = getUnionBounds(movable)
  if (!bounds) return document
  const delta = clampMove(document.label, bounds, dx, dy)
  return updateElements(
    document,
    movable.map((element) => element.id),
    (element) => ({
      ...element,
      x: roundMm(element.x + delta.x),
      y: roundMm(element.y + delta.y),
    }),
  )
}

/** Sets a new box. Text that followed its content (`hug`) switches to wrapping. */
export function setElementRect(document: LabelDocument, id: string, rect: Rect): LabelDocument {
  return updateElements(document, id, (element) => {
    const { x, y, width, height } = rect
    const isResized = width !== element.width || height !== element.height
    return isTextLike(element) && element.fit === 'hug' && isResized
      ? { ...element, x, y, width, height, fit: 'wrap' }
      : { ...element, x, y, width, height }
  })
}

/** Resizes by dragging a handle to a point (snap the point first, see `snapPoint`). */
export function resizeElement(
  document: LabelDocument,
  id: string,
  handle: ResizeHandle,
  point: Point,
  options: { keepAspect?: boolean } = {},
): LabelDocument {
  const element = getElement(document, id)
  if (!element || element.locked) return document
  const isLine = element.type === 'line'
  const rect = resizeToPoint(element, handle, point, {
    ...options,
    minSize: isLine ? 0.1 : undefined,
  })
  return setElementRect(document, id, rect)
}

/** Resizes and scales the font with it, for dragging the corner of a text element. */
export function scaleTextElement(
  document: LabelDocument,
  id: string,
  handle: ResizeHandle,
  point: Point,
): LabelDocument {
  return updateElements(document, id, (element) => {
    if (!isTextLike(element) || element.locked) return element
    const rect = resizeToPoint(element, handle, point, { keepAspect: true })
    const wanted = element.fontSize * (rect.height / element.height)
    // As far as both the font and the box may grow.
    const room = RANGES.side[1] / Math.max(element.width, element.height)
    const largest = Math.floor(element.fontSize * room * 10) / 10
    const fontSize = Math.min(clampTo(Math.round(wanted * 10) / 10, RANGES.fontSize), largest)
    const scale = fontSize / element.fontSize
    const [fx, fy] = handlePositions[handle]
    const width = element.width * scale
    const height = element.height * scale
    return { ...element, ...resizeAround(element, width, height, [1 - fx, 1 - fy]), fontSize }
  })
}

/**
 * Sets the rotation (absolute, degrees clockwise). A group turns as one, until its first element has
 * that rotation.
 */
export function rotateElements(
  document: LabelDocument,
  ids: ElementIds,
  rotation: number,
): LabelDocument {
  const units = getMovableUnits(document, toArray(ids))
  return rotateUnits(document, units, ([first]) => rotation - (first?.rotation ?? 0))
}

/** Turns by an angle, e.g. 90 for the toolbar button. A group turns as one. */
export function rotateElementsBy(
  document: LabelDocument,
  ids: ElementIds,
  degrees: number,
): LabelDocument {
  return rotateUnits(document, getMovableUnits(document, toArray(ids)), () => degrees)
}

export const labelAlignments = ['left', 'center', 'right', 'top', 'middle', 'bottom'] as const
export type LabelAlignment = (typeof labelAlignments)[number]

/**
 * Aligns the bounding box of each element or group to the label. Edges align to the safe margin;
 * what is wider than the safe area aligns to the label edge instead.
 */
export function alignElements(
  document: LabelDocument,
  ids: ElementIds,
  alignment: LabelAlignment,
): LabelDocument {
  const canvas = getCanvasSize(document.label)
  const isHorizontal = alignment === 'left' || alignment === 'center' || alignment === 'right'
  const total = isHorizontal ? canvas.width : canvas.height
  return moveUnits(document, getMovableUnits(document, toArray(ids)), (bounds) => {
    const size = isHorizontal ? bounds.width : bounds.height
    const margin = size <= total - 2 * document.label.safeMargin ? document.label.safeMargin : 0
    let target = (total - size) / 2
    if (alignment === 'left' || alignment === 'top') target = margin
    if (alignment === 'right' || alignment === 'bottom') target = total - margin - size
    return isHorizontal ? { x: target } : { y: target }
  })
}

function scaleElement(element: LabelElement, scale: number, from: Size, to: Size): LabelElement {
  const width = roundMm(element.width * scale)
  const height = roundMm(element.height * scale)
  // Scaled around the centre of the label.
  const cx = to.width / 2 + (element.x + element.width / 2 - from.width / 2) * scale
  const cy = to.height / 2 + (element.y + element.height / 2 - from.height / 2) * scale
  const box = { x: roundMm(cx - width / 2), y: roundMm(cy - height / 2), width, height }
  if (isTextLike(element)) {
    return clampElement({
      ...element,
      ...box,
      fontSize: Math.round(element.fontSize * scale * 10) / 10,
    })
  }
  if (element.type === 'shape') {
    return clampElement({
      ...element,
      ...box,
      strokeWidth: roundMm(element.strokeWidth * scale),
      cornerRadius: roundMm(element.cornerRadius * scale),
    })
  }
  return clampElement({ ...element, ...box })
}

/**
 * Changes size, shape or orientation. With `scaleContent` the design is scaled uniformly to the new
 * canvas and centred ("Fit to 40 × 30 mm"); otherwise elements only move as far as needed to stay
 * reachable.
 */
export function setLabel(
  document: LabelDocument,
  changes: Partial<LabelDefinition>,
  options: { scaleContent?: boolean } = {},
): LabelDocument {
  const label = { ...document.label, ...changes }
  if (label.shape === 'round') label.height = label.width
  if (label.shape !== 'tape') label.autoLength = false
  Object.assign(label, clampLabel(label))
  const from = getCanvasSize(document.label)
  const to = getCanvasSize(label)
  if (options.scaleContent) {
    const scale = Math.min(to.width / from.width, to.height / from.height)
    return {
      ...document,
      label,
      border:
        document.border &&
        clampBorder({
          offset: roundMm(document.border.offset * scale),
          thickness: roundMm(document.border.thickness * scale),
        }),
      elements: document.elements.map((element) => scaleElement(element, scale, from, to)),
    }
  }
  const units = getUnits(
    document,
    document.elements.map((element) => element.id),
  )
  return moveUnits({ ...document, label }, units, (bounds) => {
    const delta = clampMove(label, bounds, 0, 0)
    return { x: bounds.x + delta.x, y: bounds.y + delta.y }
  })
}

/** A thin line within the safe margin, so that it does not touch what is already on the label. */
export function createBorder(label: LabelDefinition): LabelBorder {
  return { offset: roundMm(label.safeMargin / 2), thickness: 0.3 }
}

export function setBorder(document: LabelDocument, border: LabelBorder | null): LabelDocument {
  return { ...document, border }
}

export function setOrientation(document: LabelDocument, orientation: Orientation): LabelDocument {
  return setLabel(document, { orientation })
}

/** Whether copies differ, so that each one has to be rendered (`copyIndex`). */
export function hasSerial(document: LabelDocument): boolean {
  return document.elements.some((element) => element.type === 'serial' && !element.hidden)
}
