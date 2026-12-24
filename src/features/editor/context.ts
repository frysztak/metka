import {
  createContext,
  type PointerEvent,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react'
import type { ElementType, LabelElement } from '@/lib/label'
import type { EditorDialog } from './dialogs/types'
import { type EditorState, type EditorStore, getDocument, getSelection } from './model/store'

export interface EditorContextValue {
  store: EditorStore
  /** Moves the keyboard focus to the canvas, so that shortcuts such as the arrow keys work. */
  focusCanvas: () => void
  openDialog: (dialog: EditorDialog) => void
  /** Asks for the picture or icon first where one is needed. */
  addElement: (type: ElementType) => void
  /** Opens the file picker to exchange the picture of an element. */
  pickImage: (replacedId: string) => void
  /** Opens the icon picker to exchange the icon of elements. */
  pickIcon: (replacedIds: readonly string[]) => void
}

export const EditorContext = createContext<EditorContextValue | null>(null)

export function useEditorContext(): EditorContextValue {
  const value = use(EditorContext)
  if (!value) throw new Error('Not inside an editor')
  return value
}

/** `selector` must return a primitive or an object that is part of the state. */
export function useEditor<T>(selector: (state: EditorState) => T): T {
  const { store } = useEditorContext()
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()))
}

/**
 * For controls that change the label: shows what `action`, the same as on a click, would do while the
 * mouse is over the control. Not for actions that do more than edit, see `EditorStore.preview`.
 */
export function getHoverPreview(store: EditorStore, action: (() => void) | undefined) {
  if (!action) return {}
  return {
    onPointerEnter: (event: PointerEvent) => {
      // A finger is only there while it taps.
      if (event.pointerType !== 'touch') store.preview(action)
    },
    onPointerLeave: () => store.preview(null),
  }
}

/** Without unfinished gestures, so that dragging does not render the panels again. */
export const useDocument = () => useEditor(getDocument)

export function useSelectedElements(): LabelElement[] {
  const document = useDocument()
  const selection = useEditor(getSelection)
  return document.elements.filter((element) => selection.includes(element.id))
}

export function useMediaQuery(query: string): boolean {
  const [list] = useState(() => matchMedia(query))
  return useSyncExternalStore(
    (listener) => {
      list.addEventListener('change', listener)
      return () => list.removeEventListener('change', listener)
    },
    () => list.matches,
  )
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title
    return () => {
      document.title = 'Metka'
    }
  }, [title])
}
