/** Queries and hooks for labels, shared by the home screen, the editor and the print dialog. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Autosave } from './autosave'
import type { LabelDocument } from './label'
import { queryClient, trpc, trpcClient } from './trpc'

/**
 * Document of a label in a list, for its thumbnail. The revision is part of the key, so the answer
 * never goes stale and a changed label is loaded again by itself. Its `name` may be outdated; use
 * the one from the list.
 */
export function labelThumbnailOptions(label: { id: string; revision: number }) {
  return trpc.labels.get.queryOptions(
    { id: label.id, revision: label.revision },
    { staleTime: Infinity },
  )
}

/** Current state of a label, for opening it. Always asks the server. */
export function labelQueryOptions(id: string) {
  return trpc.labels.get.queryOptions({ id }, { staleTime: 0, refetchOnWindowFocus: false })
}

async function saveDocument(id: string, document: LabelDocument, baseRevision: number) {
  const result = await trpcClient.labels.updateDocument.mutate({ id, document, baseRevision })
  if (result.status === 'conflict') return result
  // So that leaving the editor and opening the label again does not show the old state.
  queryClient.setQueryData(trpc.labels.get.queryKey({ id }), { ...result.label, document })
  void queryClient.invalidateQueries(trpc.labels.list.pathFilter())
  return { status: 'saved' as const, revision: result.label.revision }
}

/**
 * Autosave for an open label. Call `autosave.schedule(document)` after every change; pending changes
 * are sent when the component unmounts or the page is hidden. Give the component `key={label.id}`:
 * the label is only read on the first render.
 */
export function useLabelAutosave(label: { id: string; revision: number }) {
  const [autosave] = useState(
    () =>
      new Autosave<LabelDocument>({
        revision: label.revision,
        save: (document, baseRevision) => saveDocument(label.id, document, baseRevision),
      }),
  )
  const state = useSyncExternalStore(autosave.subscribe, autosave.getState)

  useEffect(() => {
    const saveNow = () => {
      if (document.visibilityState === 'hidden') void autosave.flush()
    }
    // Asks before closing the tab while there is something left to save.
    const confirmLeaving = (event: BeforeUnloadEvent) => {
      if (autosave.getState().status !== 'saved') event.preventDefault()
    }
    document.addEventListener('visibilitychange', saveNow)
    window.addEventListener('beforeunload', confirmLeaving)
    return () => {
      document.removeEventListener('visibilitychange', saveNow)
      window.removeEventListener('beforeunload', confirmLeaving)
      void autosave.flush()
    }
  }, [autosave])

  return { autosave, state }
}
