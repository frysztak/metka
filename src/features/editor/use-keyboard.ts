import { useEffect, useRef } from 'react'
import { handleCopy, handlePaste } from './clipboard'
import type { EditorStore } from './model/store'
import { getFocusKind, isGlobalShortcut, matchShortcut, type ShortcutId } from './shortcuts'

/** What a key does. Returns `false` if it does nothing now, so that the browser may use it. */
export type RunShortcut = (id: ShortcutId, event: KeyboardEvent) => boolean

/** Shortcuts and clipboard for the whole page, except while something else uses the keyboard. */
export function useEditorKeyboard(
  store: EditorStore,
  run: RunShortcut,
  /** Returns whether there was something to leave. */
  onEscape: () => boolean,
): void {
  const latest = useRef({ run, onEscape })
  useEffect(() => {
    latest.current = { run, onEscape }
  }, [run, onEscape])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const focus = getFocusKind(event.target)
      if (event.key === 'Escape') {
        if (focus !== 'typing' && latest.current.onEscape()) event.preventDefault()
        return
      }
      const id = matchShortcut(event)
      if (!id) return
      if (focus === 'typing' && !isGlobalShortcut(id)) return
      if (focus === 'widget' && !event.ctrlKey && !event.metaKey) return
      if (focus === 'button' && id === 'edit-text') return
      // Behind a dialog or menu nothing should happen, wherever the focus is.
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      if (latest.current.run(id, event)) event.preventDefault()
    }
    const isForCanvas = (event: ClipboardEvent) =>
      !event.defaultPrevented &&
      getFocusKind(event.target) !== 'typing' &&
      (window.getSelection()?.toString() ?? '') === ''
    const onCopy = (event: ClipboardEvent) => {
      if (isForCanvas(event)) handleCopy(store, event, event.type === 'cut')
    }
    const onPaste = (event: ClipboardEvent) => {
      if (isForCanvas(event)) handlePaste(store, event)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('copy', onCopy)
    window.addEventListener('cut', onCopy)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('cut', onCopy)
      window.removeEventListener('paste', onPaste)
    }
  }, [store])
}
