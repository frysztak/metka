/**
 * Copying and pasting elements, also between labels and browser tabs. Works through the clipboard
 * events, because the asynchronous clipboard API needs HTTPS and a permission.
 */
import { toast } from 'sonner'
import { z } from 'zod'
import { createId } from '@/lib/id'
import {
  clampMove,
  getUnionBounds,
  isTextLike,
  type LabelElement,
  labelElementSchema,
  LIMITS,
  resolveText,
  roundMm,
} from '@/lib/label'
import { createLocalizedElement } from '@/lib/label/names'
import { m } from '@/paraglide/messages'
import { addElement, addImageFiles, insertElements, removeSelected } from './commands'
import type { EditorStore } from './model/store'
import { formatShortcut } from './shortcuts'

const MIME_TYPE = 'application/x-metka-elements'
const elementsSchema = z.array(labelElementSchema).min(1).max(LIMITS.elements)
const PASTE_OFFSET = 2

/** Kept for the menu, where the system clipboard may be out of reach. */
let copied: { elements: readonly LabelElement[]; text: string } | null = null
/** Repeated pastes do not land on top of each other. */
let pasteCount = 0

export const canPasteFromMemory = () => copied !== null

function getText(elements: readonly LabelElement[]): string {
  return elements
    .map((element) => {
      if (isTextLike(element)) return resolveText(element)
      return element.type === 'barcode' || element.type === 'qr' ? element.value : ''
    })
    .filter((text) => text !== '')
    .join('\n')
}

function remember(store: EditorStore): typeof copied {
  const elements = store.selectedElements
  if (elements.length === 0) return null
  copied = { elements, text: getText(elements) }
  pasteCount = 0
  return copied
}

export function handleCopy(store: EditorStore, event: ClipboardEvent, isCut: boolean): void {
  const content = remember(store)
  if (!content || !event.clipboardData) return
  event.preventDefault()
  event.clipboardData.setData(MIME_TYPE, JSON.stringify(content.elements))
  event.clipboardData.setData('text/plain', content.text)
  if (isCut) removeSelected(store)
}

function pasteElements(store: EditorStore, elements: readonly LabelElement[]): void {
  const { label } = store.document
  const ids = new Set(store.document.elements.map((element) => element.id))
  // Next to the original, or in place if that is gone or on another label.
  if (pasteCount === 0 && elements.some((element) => ids.has(element.id))) pasteCount = 1
  const offset = pasteCount * PASTE_OFFSET
  pasteCount++
  const bounds = getUnionBounds(elements)
  if (!bounds) return
  const delta = clampMove(label, bounds, offset, offset)
  insertElements(
    store,
    elements.map((element) => ({
      ...element,
      id: createId(),
      locked: false,
      x: roundMm(element.x + delta.x),
      y: roundMm(element.y + delta.y),
    })),
  )
}

function pasteText(store: EditorStore, text: string): void {
  const content = text.replace(/\r\n?/g, '\n').trim().slice(0, LIMITS.textLength)
  if (content === '') return
  addElement(store, { ...createLocalizedElement('text'), content })
}

function parseElements(json: string): LabelElement[] | null {
  try {
    return elementsSchema.safeParse(JSON.parse(json)).data ?? null
  } catch {
    return null
  }
}

export function handlePaste(store: EditorStore, event: ClipboardEvent): void {
  const data = event.clipboardData
  if (!data) return
  const elements = parseElements(data.getData(MIME_TYPE) || 'null')
  const images = Array.from(data.files).filter((file) => file.type.startsWith('image/'))
  event.preventDefault()
  if (elements) pasteElements(store, elements)
  else if (images.length > 0) void addImageFiles(store, images)
  else pasteText(store, data.getData('text/plain'))
}

/** For the menu. Fires the same event as the keyboard shortcut. */
export function copySelected(store: EditorStore, isCut = false): void {
  const onCopy = (event: ClipboardEvent) => {
    event.stopImmediatePropagation()
    handleCopy(store, event, isCut)
  }
  window.addEventListener('copy', onCopy, { capture: true, once: true })
  // Deprecated, but the only way that also works over plain HTTP.
  const isDone = document.execCommand('copy')
  window.removeEventListener('copy', onCopy, { capture: true })
  if (!isDone && remember(store) && isCut) removeSelected(store)
}

/** For the menu, where no paste event is available. */
export async function pasteFromMenu(store: EditorStore): Promise<void> {
  let items: ClipboardItems | null = null
  try {
    items = await navigator.clipboard.read()
  } catch {
    // Not allowed, or not a secure context: only what was copied here can be pasted.
  }
  for (const item of items ?? []) {
    const type = item.types.find((name) => name.startsWith('image/'))
    if (type) {
      // oxlint-disable-next-line no-await-in-loop -- returns right away
      return addImageFiles(store, [await item.getType(type)])
    }
    if (item.types.includes('text/plain')) {
      // oxlint-disable-next-line no-await-in-loop -- returns right away
      const text = await (await item.getType('text/plain')).text()
      if (text === '' || text === copied?.text) break
      return pasteText(store, text)
    }
  }
  if (copied) pasteElements(store, copied.elements)
  else toast.info(m.editor_paste_hint({ keys: formatShortcut('paste') }))
}
