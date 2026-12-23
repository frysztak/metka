import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { Autosave } from '@/lib/autosave'
import type { LabelDocument } from '@/lib/label'
import { prepareLabel } from '@/lib/label/render'
import { labelConfirmationOptions } from '@/lib/labels'
import { resolveCopy } from '@/lib/open-label'
import { m } from '@/paraglide/messages'
import { isNotFound } from './save-errors'
import type { SaveState } from './saving'

export interface OpenedLabel {
  id: string
  name: string
  revision: number
  /** Has been through `prepareLabel`. */
  document: LabelDocument
  updatedAt: number
  /** `false`: a copy from this device; the server could not be asked for the current state. */
  isConfirmed: boolean
}

export type CopyState = 'confirmed' | 'unconfirmed' | 'deleted'

/** Asks the server about an opened copy until it answers. A newer version replaces an untouched one. */
export function useCopy(options: {
  label: OpenedLabel
  autosave: Autosave<LabelDocument>
  saveState: SaveState
  onReplace: (label: OpenedLabel) => void
}): CopyState {
  const { label, autosave, saveState, onReplace } = options
  const [isConfirmed, setConfirmed] = useState(label.isConfirmed)
  const { data: current, error } = useQuery({
    ...labelConfirmationOptions(label.id),
    enabled: !isConfirmed,
  })
  // Read again whenever the state of saving changes.
  const hasSaved = saveState.status === 'saved' && autosave.revision !== label.revision
  if (hasSaved && !isConfirmed) setConfirmed(true)
  const outcome =
    current && !isConfirmed
      ? resolveCopy({
          openedRevision: label.revision,
          savedRevision: autosave.revision,
          serverRevision: current.revision,
          hasChanges: saveState.status !== 'saved',
        })
      : null
  if (outcome === 'confirmed') setConfirmed(true)

  useEffect(() => {
    if (outcome !== 'replace' || !current) return undefined
    let isActive = true
    const replace = (document: LabelDocument) => {
      // Something may have been changed in the meantime.
      if (!isActive || autosave.getState().status !== 'saved') return
      onReplace({ ...current, document, isConfirmed: true })
      toast.info(m.editor_copy_replaced())
    }
    prepareLabel(current.document).then(replace, () => replace(current.document))
    return () => {
      isActive = false
    }
  }, [outcome, current, autosave, onReplace])

  if (isConfirmed) return 'confirmed'
  return isNotFound(error) ? 'deleted' : 'unconfirmed'
}
