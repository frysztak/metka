import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/** Marks the place on a page that shows the running task itself, so no toast has to. */
export const TASK_DOCK_PROPS = { 'data-print-dock': '' }
const TASK_DOCK = '[data-print-dock]'
const DIALOGS = '[role=dialog],[role=alertdialog]'

/** Where a dialog is once it has finished zooming in. */
function getFinalRect(element: HTMLElement) {
  const { left, top, width, height } = element.getBoundingClientRect()
  const [halfWidth, halfHeight] = [
    Math.max(width, element.offsetWidth) / 2,
    Math.max(height, element.offsetHeight) / 2,
  ]
  const [x, y] = [left + width / 2, top + height / 2]
  return {
    left: x - halfWidth,
    right: x + halfWidth,
    top: y - halfHeight,
    bottom: y + halfHeight,
  }
}

function isInTheWay(notice: HTMLElement): boolean {
  const own = notice.getBoundingClientRect()
  return [...document.querySelectorAll<HTMLElement>(DIALOGS)].some((dialog) => {
    const rect = getFinalRect(dialog)
    return (
      own.left < rect.right &&
      own.right > rect.left &&
      own.top < rect.bottom &&
      own.bottom > rect.top
    )
  })
}

/**
 * Content of a toast that disappears while it would cover a part of an open dialog and comes back
 * afterwards. The dialogs of this feature show the task with `TaskLine` meanwhile. The toast needs
 * `toastClassName`: also its empty box would catch clicks.
 */
export function Unobtrusive({ hasDock, children }: { hasDock?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [isHidden, setIsHidden] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() =>
        setIsHidden(
          isInTheWay(element) || (hasDock === true && document.querySelector(TASK_DOCK) !== null),
        ),
      )
    }
    update()
    const mutations = new MutationObserver(update)
    mutations.observe(document.body, { childList: true, subtree: true })
    const sizes = new ResizeObserver(update)
    sizes.observe(element)
    sizes.observe(document.body)
    // The toast slides in, and dialogs grow with their content.
    const events = ['animationend', 'transitionend', 'resize'] as const
    for (const event of events) window.addEventListener(event, update, true)
    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      sizes.disconnect()
      for (const event of events) window.removeEventListener(event, update, true)
    }
  }, [hasDock])
  return (
    <div
      ref={ref}
      data-covered={isHidden || undefined}
      className={cn('w-(--width) max-sm:w-full', isHidden && 'invisible')}
    >
      {children}
    </div>
  )
}

export const toastClassName = 'has-data-covered:invisible'
