import { useState } from 'react'
import { getAnnouncement, getWarningTexts } from './task-texts'
import { usePrintTask } from './use-printers'

/**
 * Tells screen readers what happens to the print task, each event once. The cards, the lines in dialogs
 * and the toasts show the same task in several places and come and go, so none of them is a live region.
 * Base UI leaves elements with `aria-live` exposed while a dialog hides the rest of the page.
 */
export function PrintAnnouncer() {
  const task = usePrintTask()
  const { key, text, isUrgent } = getAnnouncement(task)
  // The text also changes within an event, for example with every copy.
  const [spoken, setSpoken] = useState({ key, text, isUrgent })
  if (spoken.key !== key) setSpoken({ key, text, isUrgent })
  return (
    <div className="sr-only" data-print-announcer>
      <p aria-live="polite">{spoken.isUrgent ? '' : spoken.text}</p>
      <p aria-live="assertive">{spoken.isUrgent ? spoken.text : ''}</p>
      <p aria-live="polite">{task ? getWarningTexts(task).join(' ') : ''}</p>
    </div>
  )
}
