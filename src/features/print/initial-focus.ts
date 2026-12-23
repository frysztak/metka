import { type RefObject, useEffect, useRef } from 'react'

/**
 * For `ref` and `initialFocus` of a dialog: starts at the control marked with `data-autofocus` instead
 * of the close button. A text field only gets the focus with a mouse or keyboard, since on a phone the
 * on-screen keyboard would cover the dialog.
 */
export function useInitialFocus() {
  const ref: RefObject<HTMLDivElement | null> = useRef(null)
  const initialFocus = (type: string) => {
    const target = ref.current?.querySelector<HTMLElement>('[data-autofocus]')
    return type === 'touch' && target instanceof HTMLInputElement ? ref.current : (target ?? true)
  }
  return { ref, initialFocus }
}

/** For the heading of a step that replaces the one the focus was in. Give it `tabIndex={-1}`. */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => ref.current?.focus(), [])
  return ref
}
