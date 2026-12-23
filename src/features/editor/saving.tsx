/** Everything about the state of saving: the note in the header, banners and dialogs. */
import { useMutation, useQuery } from '@tanstack/react-query'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { CheckIcon, CloudOffIcon, TriangleAlertIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { showMutationError } from '@/components/layout/server-connection'
import { getServerState, type ServerState } from '@/components/layout/server-state'
import { LabelCanvas } from '@/components/label-canvas'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { Autosave, AutosaveState } from '@/lib/autosave'
import { getCanvasSize, getElement, type LabelDocument } from '@/lib/label'
import { getLayerName } from '@/lib/label/names'
import { prepareLabel } from '@/lib/label/render'
import { withTimeout } from '@/lib/open-label'
import { queryClient, trpc, trpcClient } from '@/lib/trpc'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { useDocument, useEditorContext } from './context'
import { LabelCopier } from './save-as-new'
import type { CopyState } from './use-copy'
import { getSaveFailure, type SaveFailure } from './save-errors'
import { getSaveProblem, isTemporary, type SaveProblem, SaveRetry } from './save-retry'

export type SaveState = AutosaveState<LabelDocument>

/** How often to look for the server while something is wrong, and otherwise. */
const CHECK_AGAIN_MS = 4000
const CHECK_MS = 30_000
/** The server answers this at once, but a slow network may be busy with a large label. */
const HEALTH_TIMEOUT_MS = 10_000
/** Saving takes so long that the server may be away. */
const SLOW_SAVE_MS = 5000

/** Stays the reason until something has been saved, whatever is changed. */
const isLasting = (failure: SaveFailure | null) =>
  isTemporary(failure) || failure?.kind === 'deleted'

export interface Saving {
  server: ServerState
  /** Why the last attempt failed. After temporary failures kept until something has been saved. */
  failure: SaveFailure | null
}

/** Watches the server and saves what is waiting as soon as it works again. */
export function useSaving(autosave: Autosave<LabelDocument>, state: SaveState): Saving {
  const [seen, setSeen] = useState(state)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  if (state !== seen) {
    setSeen(state)
    if (state.status === 'error') setFailure(getSaveFailure(state.error))
    // Otherwise the banner would vanish for a moment with every new attempt.
    else if (state.status !== 'saving' || !isLasting(failure)) setFailure(null)
  }
  const hasFailed = isTemporary(failure)
  const [retry] = useState(() => new SaveRetry())
  const [isSlow, setSlow] = useState(false)
  const isWaiting = state.status === 'saving'
  if (isSlow && !isWaiting) setSlow(false)
  const health = useQuery({
    ...trpc.health.queryOptions(undefined, {
      retry: false,
      staleTime: 0,
      refetchInterval: (query) =>
        hasFailed || isSlow || query.state.status === 'error' ? CHECK_AGAIN_MS : CHECK_MS,
      // Somebody may wait for the server in another tab.
      refetchIntervalInBackground: hasFailed || isSlow,
    }),
    // Without a limit a server that has vanished would never be noticed.
    queryFn: ({ signal }) =>
      withTimeout(
        HEALTH_TIMEOUT_MS,
        (own) => trpcClient.health.query(undefined, { signal: own }),
        signal,
      ),
  })
  // The query forgets it while it tries again.
  const [lastError, setLastError] = useState(health.error)
  if (health.error && health.error !== lastError) setLastError(health.error)
  const server = getServerState(health, lastError)
  const { refetch, dataUpdatedAt: workedAt } = health

  useEffect(() => {
    if (!isWaiting) return undefined
    const timer = setTimeout(() => {
      setSlow(true)
      void refetch()
    }, SLOW_SAVE_MS)
    return () => clearTimeout(timer)
  }, [isWaiting, refetch])
  useEffect(() => {
    const next = retry.follow({ state, server, workedAt, now: Date.now() })
    // Tells at once whether the server is the problem.
    if (next === 'check') void refetch()
    if (next === 'save') void autosave.retry()
  }, [autosave, retry, state, server, workedAt, refetch])
  return { server, failure }
}

export function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  const content: Record<SaveState['status'], ReactNode> = {
    saved: (
      <>
        <CheckIcon className="size-3.5" strokeWidth={1.75} />
        {m.editor_saved()}
      </>
    ),
    saving: (
      <>
        <Spinner className="size-3.5" />
        {m.editor_saving()}
      </>
    ),
    error: (
      <>
        <CloudOffIcon className="size-3.5" strokeWidth={1.75} />
        {m.editor_not_saved()}
      </>
    ),
    conflict: (
      <>
        <TriangleAlertIcon className="size-3.5" strokeWidth={1.75} />
        {m.editor_not_saved()}
      </>
    ),
  }
  const hasProblem = state.status === 'error' || state.status === 'conflict'
  return (
    <span className="flex items-center gap-1.5">
      <output
        className={cn(
          'flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground',
          hasProblem && 'text-destructive',
        )}
      >
        {content[state.status]}
      </output>
      {state.status === 'error' && (
        <Button variant="outline" size="xs" className="pointer-coarse:h-11" onClick={onRetry}>
          {m.action_retry()}
        </Button>
      )}
    </span>
  )
}

/** The same in one word, for the header on phones. */
export function getSaveStatusText(state: SaveState): string {
  if (state.status === 'saved') return m.editor_saved()
  return state.status === 'saving' ? m.editor_saving() : m.editor_not_saved()
}

function Banner({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <TriangleAlertIcon className="size-4 shrink-0" strokeWidth={1.75} />
      <p className="min-w-60 flex-1">{children}</p>
      {action}
    </div>
  )
}

const problemTexts: Record<Exclude<SaveProblem, 'deleted'>, () => string> = {
  unreachable: m.editor_server_unreachable,
  unwritable: m.editor_server_unwritable,
  'server-error': m.editor_server_error,
  'too-large': m.editor_limit_size,
  invalid: m.editor_save_refused,
  refused: m.editor_save_refused,
}

const DELETED: SaveFailure = { kind: 'deleted' }

interface SaveBannerProps extends Saving {
  state: SaveState
  autosave: Autosave<LabelDocument>
  copy: CopyState
  /** When the opened copy was saved. */
  copyDate: number
  name: string
  onRetry: () => void
}

export function SaveBanner(props: SaveBannerProps) {
  const { copy, copyDate } = props
  return (
    <>
      {copy === 'unconfirmed' && (
        <Banner>
          {m.editor_copy_unconfirmed({
            date: new Date(copyDate).toLocaleString(getLocale(), {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
        </Banner>
      )}
      <ProblemBanner {...props} />
    </>
  )
}

function ProblemBanner(props: SaveBannerProps) {
  const { state, server, name, onRetry } = props
  const failure = props.copy === 'deleted' ? DELETED : props.failure
  const problem = getSaveProblem(state.status, failure, server)
  if (problem === null) return null
  if (problem === 'deleted') return <DeletedBanner name={name} autosave={props.autosave} />
  if (failure?.kind === 'invalid' && failure.elementId !== null) {
    return <InvalidElementBanner id={failure.elementId} />
  }
  return (
    <Banner
      action={
        state.status !== 'saved' && (
          <Button
            variant="outline"
            size="sm"
            className="text-foreground max-lg:h-11"
            onClick={onRetry}
          >
            {m.action_retry()}
          </Button>
        )
      }
    >
      {problemTexts[problem]()}
    </Banner>
  )
}

/** Should not happen, as edits are kept within the limits. If it does, the user can help it. */
function InvalidElementBanner({ id }: { id: string }) {
  const { store } = useEditorContext()
  const element = getElement(useDocument(), id)
  if (!element) return <Banner>{m.editor_save_refused()}</Banner>
  return (
    <Banner
      action={
        <Button
          variant="outline"
          size="sm"
          className="text-foreground max-lg:h-11"
          onClick={() => store.select([id])}
        >
          {m.editor_save_invalid_select()}
        </Button>
      }
    >
      {m.editor_save_invalid({ name: getLayerName(element) })}
    </Banner>
  )
}

/** The label was deleted on another device while it was open here. */
function DeletedBanner(props: { name: string; autosave: Autosave<LabelDocument> }) {
  const { name, autosave } = props
  const { store } = useEditorContext()
  const navigate = useNavigate()
  const [copier] = useState(() => new LabelCopier())
  const create = useMutation({
    mutationFn: () => copier.save(name, () => store.document),
    onError: showMutationError,
    onSuccess: async (id) => {
      // Everything is in the new label. Leaving must not try to save the old one.
      autosave.discard()
      void queryClient.invalidateQueries(trpc.labels.list.pathFilter())
      await navigate({
        to: '/labels/$labelId',
        params: { labelId: id },
        replace: true,
        ignoreBlocker: true,
      })
    },
  })
  return (
    <Banner
      action={
        <Button
          variant="outline"
          size="sm"
          className="text-foreground data-disabled:opacity-50 max-lg:h-11"
          disabled={create.isPending}
          focusableWhenDisabled
          onClick={() => !copier.isSaving && create.mutate()}
        >
          {m.editor_save_as_new()}
        </Button>
      }
    >
      {m.editor_deleted_elsewhere()}
    </Banner>
  )
}

const PREVIEW = { width: 200, height: 130 }

/** Asks which version to keep after the label was changed on another device or in another tab. */
export function ConflictDialog(props: { state: SaveState; autosave: Autosave<LabelDocument> }) {
  const { state, autosave } = props
  const { store } = useEditorContext()
  const document = useDocument()
  const [isTaking, setTaking] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const isOpen = state.status === 'conflict'

  const takeTheirs = async () => {
    if (state.status !== 'conflict') return
    const theirs = state.current.document
    setTaking(true)
    // The dialog stays until this is done. Whatever changes in the meantime must not be saved over
    // their version, so accepting and replacing happen in one go. A missing font is no obstacle.
    const prepared = await prepareLabel(theirs).catch(() => theirs)
    setTaking(false)
    if (autosave.acceptCurrent()) store.replaceDocument(prepared)
  }

  return (
    <AlertDialog open={isOpen}>
      {/* Not a button: somebody may be typing when this appears, and one choice is final. */}
      <AlertDialogContent initialFocus={title}>
        <AlertDialogHeader>
          <AlertDialogTitle ref={title} tabIndex={-1} className="outline-none">
            {m.editor_conflict_title()}
          </AlertDialogTitle>
          <AlertDialogDescription>{m.editor_conflict_body()}</AlertDialogDescription>
        </AlertDialogHeader>
        {isOpen && (
          <div className="grid grid-cols-2 gap-3">
            <Version title={m.editor_conflict_mine()} document={document} />
            <Version title={m.editor_conflict_theirs()} document={state.current.document} />
          </div>
        )}
        <AlertDialogFooter>
          <Button
            variant="outline"
            className="data-disabled:opacity-50 max-lg:h-11"
            disabled={isTaking}
            focusableWhenDisabled
            onClick={() => void takeTheirs()}
          >
            {m.editor_conflict_use_theirs()}
          </Button>
          <Button
            className="data-disabled:opacity-50 max-lg:h-11"
            disabled={isTaking}
            focusableWhenDisabled
            onClick={() => void autosave.overwrite()}
          >
            {m.editor_conflict_keep_mine()}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Version({ title, document }: { title: string; document: LabelDocument }) {
  const { width, height } = getCanvasSize(document.label)
  const scale = Math.min(PREVIEW.width / width, PREVIEW.height / height)
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <div className="flex h-40 items-center justify-center overflow-hidden rounded-lg border bg-muted">
        <LabelCanvas document={document} pixelsPerMm={scale * 0.8} aria-label={title} />
      </div>
      <figcaption className="text-center text-[13px] text-muted-foreground">{title}</figcaption>
    </figure>
  )
}

const LEAVE_TIMEOUT_MS = 3000

/** Saves before going to another page, and asks if that does not work. */
export function LeaveGuard({ autosave }: { autosave: Autosave<LabelDocument> }) {
  const [isLeaving, setLeaving] = useState(false)
  const blocker = useBlocker({
    shouldBlockFn: async () => {
      if (autosave.getState().status === 'saved') return false
      setLeaving(true)
      const timeout = new Promise<void>((resolve) => {
        setTimeout(resolve, LEAVE_TIMEOUT_MS)
      })
      await Promise.race([autosave.flush(), timeout])
      setLeaving(false)
      return autosave.getState().status !== 'saved'
    },
    // Closing the tab is covered by `useLabelAutosave`.
    enableBeforeUnload: false,
    withResolver: true,
  })
  const stay = useRef<HTMLButtonElement>(null)
  const isBlocked = blocker.status === 'blocked'
  return (
    <>
      {isLeaving && <output className="sr-only">{m.editor_saving()}</output>}
      <AlertDialog open={isBlocked} onOpenChange={(isOpen) => !isOpen && blocker.reset?.()}>
        <AlertDialogContent initialFocus={stay}>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.editor_leave_title()}</AlertDialogTitle>
            <AlertDialogDescription>{m.editor_leave_body()}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="outline"
              className="text-destructive max-lg:h-11"
              onClick={() => {
                // Otherwise closing the editor would save them after all.
                autosave.discard()
                blocker.proceed?.()
              }}
            >
              {m.editor_leave_discard()}
            </Button>
            <Button ref={stay} className="max-lg:h-11" onClick={() => blocker.reset?.()}>
              {m.editor_leave_stay()}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
