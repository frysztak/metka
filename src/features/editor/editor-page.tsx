import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { TRPCClientError } from '@trpc/client'
import { useEffect, useState } from 'react'
import { PageMessage } from '@/components/layout/page-message'
import { Button, buttonVariants } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { LabelDocument } from '@/lib/label'
import { prepareLabel } from '@/lib/label/render'
import { labelQueryOptions } from '@/lib/labels'
import { m } from '@/paraglide/messages'
import { LabelEditor } from './label-editor'

interface OpenLabel {
  id: string
  revision: number
  document: LabelDocument
}

/** Loads a label and opens it. Give it `key={id}`. */
export function EditorPage({ id }: { id: string }) {
  const query = useQuery(labelQueryOptions(id))
  // Something older may be in the cache. It is only used if the server does not answer.
  const isCurrent = query.isFetchedAfterMount || query.isError
  const loaded = isCurrent ? query.data : undefined
  const [opened, setOpened] = useState<OpenLabel | null>(null)

  useEffect(() => {
    // Later answers do not matter: from here on the editor has the document.
    if (!loaded || opened) return undefined
    let isActive = true
    const open = (document: LabelDocument) => {
      if (isActive) setOpened({ id: loaded.id, revision: loaded.revision, document })
    }
    prepareLabel(loaded.document).then(open, () => open(loaded.document))
    return () => {
      isActive = false
    }
  }, [loaded, opened])

  if (opened) {
    return <LabelEditor label={opened} name={query.data?.name ?? ''} />
  }
  if (query.isError && !query.data) {
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />
  }
  return (
    <div className="flex h-dvh items-center justify-center gap-2 text-sm text-muted-foreground">
      <Spinner aria-hidden="true" />
      <output>{m.editor_loading()}</output>
    </div>
  )
}

function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const isMissing =
    error instanceof TRPCClientError &&
    typeof error.data === 'object' &&
    error.data !== null &&
    'code' in error.data &&
    error.data.code === 'NOT_FOUND'
  return (
    <main className="flex h-dvh items-center justify-center p-4">
      <PageMessage
        title={isMissing ? m.editor_not_found_title() : m.editor_load_failed_title()}
        body={isMissing ? m.editor_not_found_body() : m.editor_load_failed_body()}
      >
        <div className="flex gap-2">
          {!isMissing && <Button onClick={onRetry}>{m.action_retry()}</Button>}
          <Link to="/" className={buttonVariants({ variant: 'outline' })}>
            {m.editor_back()}
          </Link>
        </div>
      </PageMessage>
    </main>
  )
}
