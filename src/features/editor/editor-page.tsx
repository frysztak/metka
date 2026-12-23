import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { AppShell } from '@/components/layout/app-shell'
import { PageMessage } from '@/components/layout/page-message'
import { Button, buttonVariants } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { LabelDocument } from '@/lib/label'
import { prepareLabel } from '@/lib/label/render'
import { labelQueryOptions } from '@/lib/labels'
import { trpc } from '@/lib/trpc'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { LabelEditor } from './label-editor'
import type { OpenedLabel } from './use-copy'
import { isNotFound } from './save-errors'

/** Loads a label and opens it. Give it `key={id}`. */
export function EditorPage({ id }: { id: string }) {
  const { data: loaded, error, refetch } = useQuery(labelQueryOptions(id))
  // Saving and renaming update it. Loading is up to the query above.
  const { data: current } = useQuery(trpc.labels.get.queryOptions({ id }, { enabled: false }))
  const [opened, setOpened] = useState<OpenedLabel | null>(null)

  useEffect(() => {
    // Later answers do not matter: from here on the editor has the document.
    if (!loaded || opened) return undefined
    let isActive = true
    const { label, isConfirmed } = loaded
    const open = (document: LabelDocument) => {
      if (isActive) setOpened({ ...label, document, isConfirmed })
    }
    prepareLabel(label.document).then(open, () => open(label.document))
    return () => {
      isActive = false
    }
  }, [loaded, opened])

  if (opened) {
    return (
      <LabelEditor
        // Another revision from the server is opened from scratch.
        key={opened.revision}
        label={opened}
        name={current?.name ?? opened.name}
        onReplace={setOpened}
      />
    )
  }
  if (error) return <LoadError error={error} onRetry={() => void refetch()} />
  return (
    <div className="flex h-dvh items-center justify-center gap-2 text-sm text-muted-foreground">
      <Spinner aria-hidden="true" />
      <output>{m.editor_loading()}</output>
    </div>
  )
}

function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (isNotFound(error)) {
    return (
      <AppShell>
        <PageMessage title={m.editor_not_found_title()} body={m.editor_not_found_body()}>
          <BackLink />
        </PageMessage>
      </AppShell>
    )
  }
  return (
    <main className="flex h-dvh items-center justify-center p-4">
      <PageMessage title={m.editor_load_failed_title()} body={m.editor_load_failed_body()}>
        <div className="flex gap-2">
          <Button onClick={onRetry}>{m.action_retry()}</Button>
          <BackLink />
        </div>
      </PageMessage>
    </main>
  )
}

function BackLink() {
  return (
    <Link to="/" className={cn(buttonVariants({ variant: 'outline' }))}>
      {m.editor_back()}
    </Link>
  )
}
