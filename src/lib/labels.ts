/** Queries and hooks for labels, shared by the home screen, the editor and the print dialog. */
import { createTRPCClient, httpLink } from '@trpc/client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Autosave } from './autosave'
import {
  type DocumentProblem,
  findDocumentProblem,
  isSameDocument,
  type LabelDocument,
} from './label'
import type { AppRouter } from '@/server/trpc/router'
import { queryClient, trpc } from './trpc'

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

/** The document breaks the rules of the server, so it was not even sent. */
export class DocumentProblemError extends Error {
  constructor(readonly problem: DocumentProblem) {
    super(`The label cannot be saved: ${problem.code}`)
  }
}

/** An answer that is not from the API, but e.g. from a proxy in front of it. */
export class ForeignAnswerError extends Error {
  constructor(readonly status: number) {
    super(`Unexpected answer with status ${status}`)
  }
}

/** tRPC forgets the status of answers it cannot read, but it tells whether trying again helps. */
export function checkAnswer(response: Response): Response {
  const isFromApi = response.headers.get('content-type')?.includes('json') ?? false
  if (!isFromApi) throw new ForeignAnswerError(response.status)
  return response
}

const savingClient = createTRPCClient<AppRouter>({
  links: [
    httpLink({
      url: '/api/trpc',
      fetch: async (url, init) =>
        checkAnswer(await fetch(url, { ...init, body: init?.body ?? null })),
    }),
  ],
})

async function saveDocument(id: string, document: LabelDocument, baseRevision: number) {
  const problem = findDocumentProblem(document)
  if (problem) throw new DocumentProblemError(problem)
  const result = await savingClient.labels.updateDocument.mutate({ id, document, baseRevision })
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
        isSame: isSameDocument,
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
