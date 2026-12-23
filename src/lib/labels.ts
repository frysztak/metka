/** Queries and hooks for labels, shared by the home screen, the editor and the print dialog. */
import { createTRPCClient, httpLink, TRPCClientError } from '@trpc/client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import { Autosave } from './autosave'
import {
  type DocumentProblem,
  findDocumentProblem,
  isSameDocument,
  type LabelDocument,
} from './label'
import type { AppRouter } from '@/server/trpc/router'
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

/** Current state of a label, for opening it. Asks the server; without it, takes the newest known. */
export function labelQueryOptions(id: string) {
  return {
    ...trpc.labels.get.queryOptions({ id }, { staleTime: 0, refetchOnWindowFocus: false }),
    queryFn: () => loadLabel(id),
  }
}

async function loadLabel(id: string) {
  const answer = await trpcClient.labels.get.query({ id }).catch((error: unknown) => {
    // The server has answered, e.g. that the label was deleted.
    if (error instanceof TRPCClientError && error.data) throw error
    return { error }
  })
  const known = await findKnownLabel(id)
  if ('error' in answer) {
    if (known) return known
    throw answer.error
  }
  // Without the server the service worker answers with what it was last asked for, while a thumbnail
  // may have loaded a later state.
  const isOutdated = known !== null && known.revision > answer.revision
  if (!isOutdated) return answer
  const isServerThere = await trpcClient.health.query().then(
    () => true,
    () => false,
  )
  return isServerThere ? answer : known
}

/** Thumbnails ask for a certain revision, so what they have got is stored separately. */
async function findKnownLabel(id: string) {
  const [inMemory] = queryClient
    .getQueriesData<Awaited<ReturnType<typeof trpcClient.labels.get.query>>>(
      trpc.labels.get.pathFilter(),
    )
    .flatMap(([, label]) => (label?.id === id ? [label] : []))
    .toSorted((a, b) => b.revision - a.revision)
  const stored = Math.max(0, ...(await getStoredRevisions(id)))
  if (stored <= (inMemory?.revision ?? 0)) return inMemory ?? null
  // Answered by the service worker.
  const label = await trpcClient.labels.get.query({ id, revision: stored }).catch(() => null)
  return label ?? inMemory ?? null
}

const storedInputSchema = z.object({ id: z.string(), revision: z.int() })

/** Revisions of a label among the requests of thumbnails that the service worker has stored. */
export function parseStoredRevision(url: string, id: string): number | null {
  const { pathname, searchParams } = new URL(url)
  if (!pathname.endsWith('/labels.get')) return null
  try {
    const input = storedInputSchema.safeParse(JSON.parse(searchParams.get('input') ?? 'null'))
    return input.data?.id === id ? input.data.revision : null
  } catch {
    return null
  }
}

async function getStoredRevisions(id: string): Promise<number[]> {
  // Only in secure contexts, like service workers.
  if (!('caches' in window)) return []
  try {
    const names = await caches.keys()
    const requests = await Promise.all(
      names
        .filter((name) => name.startsWith('metka-trpc'))
        .map(async (name) => (await caches.open(name)).keys()),
    )
    return requests.flat().flatMap(({ url }) => parseStoredRevision(url, id) ?? [])
  } catch {
    return []
  }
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
