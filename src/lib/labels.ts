/** Queries and hooks for labels, shared by the home screen, the editor and the print dialog. */
import { createTRPCClient, httpLink, TRPCClientError } from '@trpc/client'
import { queryOptions } from '@tanstack/react-query'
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
import { type LoadedLabel, OPEN_LIMITS, openLabel, withTimeout } from './open-label'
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

type LoadedDocument = Awaited<ReturnType<typeof trpcClient.labels.get.query>>

/** `null` for errors that are not an answer of the API. */
const getErrorCode = (error: unknown): string | null =>
  error instanceof TRPCClientError && error.data ? String(error.data.code) : null

/**
 * The label to open, see `openLabel`. Has its own key: what thumbnails, saving and renaming put into
 * the cache for `labels.get` must not open a label that the server says is gone.
 */
export function labelQueryOptions(id: string) {
  return queryOptions({
    queryKey: ['label-to-open', id],
    queryFn: () => loadLabel(id),
    staleTime: 0,
    gcTime: 0,
    // It has its own idea of when to give up.
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

/** Asks for the current state until the server answers, after a copy has been opened. */
export function labelConfirmationOptions(id: string) {
  return queryOptions({
    queryKey: ['label-confirmation', id],
    queryFn: ({ signal }) =>
      withTimeout(OPEN_LIMITS.withoutCopyMs, (own) => askServer(id, own), signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: (query) =>
      query.state.status === 'success' || isGone(query.state.error) ? false : 4000,
  })
}

const isGone = (error: unknown) => getErrorCode(error) === 'NOT_FOUND'

async function loadLabel(id: string): Promise<LoadedLabel<LoadedDocument>> {
  try {
    const loaded = await openLabel({
      findCopy: () => findCopy(id),
      ask: (signal) => askServer(id, signal),
      ping: (signal) => trpcClient.health.query(undefined, { signal }),
      isGone,
    })
    // For the name, which can be changed while the label is open.
    queryClient.setQueryData(trpc.labels.get.queryKey({ id }), loaded.label)
    return loaded
  } catch (error) {
    if (isGone(error)) await forgetCopies(id)
    throw error
  }
}

/**
 * The answer is from the server itself. The service worker would answer with its last one if the
 * server takes longer than a few seconds, but by then that one is filed under its revision.
 */
async function askServer(id: string, signal: AbortSignal): Promise<LoadedDocument> {
  await fileStoredAnswer(id)
  return trpcClient.labels.get.query({ id }, { signal })
}

/** Newest state on this device. Thumbnails ask for a certain revision, so theirs is separate. */
async function findCopy(id: string): Promise<LoadedDocument | null> {
  const inMemory = queryClient
    .getQueriesData<LoadedDocument>(trpc.labels.get.pathFilter())
    .flatMap(([, label]) => (label?.id === id ? [label] : []))
  const stored = (await findStored(id)).toSorted((a, b) => (b.revision ?? 0) - (a.revision ?? 0))
  // A thumbnail may have got something newer than it asked for, but the last ones are the newest.
  const candidates = [
    ...stored.filter(({ revision }) => revision === null),
    ...stored.filter(({ revision }) => revision !== null).slice(0, 2),
  ]
  const labels = await Promise.all(candidates.map(readStored))
  return (
    [...inMemory, ...labels.flatMap((label) => label ?? [])].toSorted(
      (a, b) => b.revision - a.revision,
    )[0] ?? null
  )
}

const storedInputSchema = z.object({ id: z.string(), revision: z.int().optional() })

/** What a stored request asked for. `null`: not for this label. */
export function parseStoredRequest(url: string, id: string): { revision: number | null } | null {
  const { pathname, searchParams } = new URL(url)
  if (!pathname.endsWith('/labels.get')) return null
  try {
    const input = storedInputSchema.safeParse(JSON.parse(searchParams.get('input') ?? 'null'))
    return input.data?.id === id ? { revision: input.data.revision ?? null } : null
  } catch {
    return null
  }
}

interface StoredAnswer {
  cache: Cache
  request: Request
  /** `null`: whatever was current. */
  revision: number | null
}

/** Answers for a label that the service worker has stored, see `scripts/api-cache.ts`. */
async function findStored(id: string): Promise<StoredAnswer[]> {
  // Only in secure contexts, like service workers.
  if (!('caches' in globalThis)) return []
  try {
    const names = (await caches.keys()).filter((name) => name.startsWith('metka-trpc'))
    const found = await Promise.all(
      names.map(async (name) => {
        const cache = await caches.open(name)
        return (await cache.keys()).flatMap((request): StoredAnswer[] => {
          const input = parseStoredRequest(request.url, id)
          return input ? [{ cache, request, revision: input.revision }] : []
        })
      }),
    )
    return found.flat()
  } catch {
    // Storage can be blocked.
    return []
  }
}

async function readStored({ cache, request }: StoredAnswer): Promise<LoadedDocument | null> {
  try {
    const response = await cache.match(request)
    // Stored by this version of the app: the name of the cache depends on the format.
    const body = (await response?.json()) as { result: { data: LoadedDocument } } | undefined
    return body?.result.data ?? null
  } catch {
    return null
  }
}

/** Files the last answer for `{ id }` under its revision, like that of a thumbnail. */
async function fileStoredAnswer(id: string): Promise<void> {
  const stored = await findStored(id)
  for (const answer of stored) {
    if (answer.revision !== null) continue
    const { cache, request } = answer
    // oxlint-disable-next-line no-await-in-loop -- there is at most one
    const label = await readStored(answer)
    if (label && !stored.some(({ revision }) => revision === label.revision)) {
      const url = new URL(request.url)
      url.searchParams.set('input', JSON.stringify({ id, revision: label.revision }))
      // oxlint-disable-next-line no-await-in-loop -- see above
      const response = await cache.match(request)
      // oxlint-disable-next-line no-await-in-loop -- see above
      if (response) await cache.put(getStoredUrl(url), response)
    }
    // oxlint-disable-next-line no-await-in-loop -- see above
    await cache.delete(request)
  }
}

/** Spelled like the requests of the tRPC client, which encodes spaces and brackets differently. */
function getStoredUrl({ origin, pathname, searchParams }: URL): string {
  return `${origin}${pathname}?input=${encodeURIComponent(searchParams.get('input') ?? '')}`
}

async function forgetCopies(id: string): Promise<void> {
  queryClient.removeQueries({
    predicate: ({ state }) =>
      typeof state.data === 'object' &&
      state.data !== null &&
      'id' in state.data &&
      state.data.id === id &&
      'document' in state.data,
  })
  void queryClient.invalidateQueries(trpc.labels.list.pathFilter())
  const stored = await findStored(id)
  await Promise.all(stored.map(({ cache, request }) => cache.delete(request)))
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

/**
 * How long a save may take. The document counts in full at 256 kbit/s, slower than any network that
 * loads the app in reasonable time: 30 s for a normal label, almost five minutes for the largest.
 */
export function getSaveTimeout(characters: number): number {
  return 30_000 + characters / 32
}

async function saveDocument(
  id: string,
  document: LabelDocument,
  baseRevision: number,
  signal: AbortSignal,
) {
  const problem = findDocumentProblem(document)
  if (problem) throw new DocumentProblemError(problem)
  const result = await withTimeout(
    getSaveTimeout(JSON.stringify(document).length),
    (own) =>
      savingClient.labels.updateDocument.mutate({ id, document, baseRevision }, { signal: own }),
    signal,
  )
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
export function useLabelAutosave(
  label: { id: string; revision: number },
  options: { isAboutDocument?: (error: unknown) => boolean } = {},
) {
  const [autosave] = useState(
    () =>
      new Autosave<LabelDocument>({
        revision: label.revision,
        save: (document, baseRevision, signal) =>
          saveDocument(label.id, document, baseRevision, signal),
        isAboutDocument: options.isAboutDocument,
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
