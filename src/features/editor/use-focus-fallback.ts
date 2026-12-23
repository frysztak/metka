import { useEffect } from 'react'

/** Dialogs and menus first get the chance to give the focus back themselves. */
const WAIT_MS = 60

const OPEN_POPUP = ['dialog', 'alertdialog', 'menu', 'listbox']
  .map((role) => `[role="${role}"]:not([data-closed])`)
  .join()

const isLost = () => document.activeElement === null || document.activeElement === document.body

/**
 * Keeps the keyboard focus from getting lost. The browser drops it when the focused element is removed
 * or disabled, e.g. a layer that was just deleted; the next Tab would then start at the top of the page.
 * It goes to the open dialog, or else to the canvas.
 */
export function useFocusFallback(focusCanvas: () => void): void {
  useEffect(() => {
    let last: Element | null = null
    let isKeyboard = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const restore = () => {
      if (!isLost()) return
      const popup = Array.from(document.querySelectorAll<HTMLElement>(OPEN_POPUP)).at(-1)
      if (popup) popup.focus({ preventScroll: true })
      else focusCanvas()
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(restore, WAIT_MS)
    }
    const onFocusIn = (event: FocusEvent) => {
      last = event.target instanceof Element ? event.target : null
    }
    // Clicking next to everything is meant to leave a field.
    const onFocusOut = (event: FocusEvent) => {
      if (isKeyboard && event.relatedTarget === null) schedule()
    }
    const onInput = (event: Event) => {
      isKeyboard = event.type === 'keydown'
    }
    // Removing or disabling an element moves the focus without an event.
    const observer = new MutationObserver(() => {
      if (last && isLost() && (!last.isConnected || last.matches(':disabled'))) {
        last = null
        schedule()
      }
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['disabled'],
    })
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    window.addEventListener('keydown', onInput, true)
    window.addEventListener('pointerdown', onInput, true)
    // The page that led here is gone, and the focus with it.
    if (isLost()) focusCanvas()
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('keydown', onInput, true)
      window.removeEventListener('pointerdown', onInput, true)
    }
  }, [focusCanvas])
}
