import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { showMutationError, useIsOffline } from '@/components/layout/server-connection'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import type { BackupFile } from '@/lib/label'
import { queryClient, trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

/** Shows what is in a backup, imports it, and then says what has been added. */
export function ImportDialog({
  backup,
  onClose,
}: {
  backup: BackupFile | null
  onClose: () => void
}) {
  // Stays while the dialog fades out.
  const [shown, setShown] = useState(backup)
  if (backup && backup !== shown) setShown(backup)
  return (
    <Dialog open={backup !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        {shown && <ImportSteps key={shown.exportedAt} backup={shown} />}
      </DialogContent>
    </Dialog>
  )
}

interface Counts {
  labels: number
  folders: number
  sizes: number
  settings?: number
}

const describe = ({ labels, folders, sizes, settings = 0 }: Counts): string[] => [
  ...(labels > 0 ? [m.home_label_count({ count: labels })] : []),
  ...(folders > 0 ? [m.home_folder_count({ count: folders })] : []),
  ...(sizes > 0 ? [m.home_size_count({ count: sizes })] : []),
  ...(settings > 0 ? [m.home_setting_count({ count: settings })] : []),
]

function ImportSteps({ backup }: { backup: BackupFile }) {
  const isOffline = useIsOffline()
  const run = useMutation(
    trpc.backup.import.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(),
      onError: showMutationError,
    }),
  )
  const result = run.data

  if (result) {
    const added = describe({ ...result.added, settings: result.settings })
    const unchanged = describe(result.unchanged)
    return (
      <>
        <div className="flex flex-col gap-2">
          <DialogTitle className="text-lg leading-snug font-semibold">
            {m.home_import_done()}
          </DialogTitle>
          {/* Read out when it replaces the question. */}
          <DialogDescription
            render={<output />}
            className="flex flex-col gap-1 text-sm text-muted-foreground"
          >
            {added.length > 0 ? (
              <span>
                {m.home_import_added()}: {added.join(', ')}
              </span>
            ) : (
              result.invalidLabels === 0 && <span>{m.home_import_nothing()}</span>
            )}
            {unchanged.length > 0 && (
              <span>
                {m.home_import_unchanged()}: {unchanged.join(', ')}
              </span>
            )}
            {result.invalidLabels > 0 && (
              <span className="text-destructive">
                {m.home_import_invalid({ count: result.invalidLabels })}
              </span>
            )}
          </DialogDescription>
        </div>
        <DialogFooter>
          <DialogClose render={<Button />}>{m.home_import_close()}</DialogClose>
        </DialogFooter>
      </>
    )
  }

  const content = describe({
    labels: backup.labels.length,
    folders: backup.folders.length,
    sizes: backup.sizes.length,
    settings: Object.keys(backup.settings).length,
  })
  const date = new Date(backup.exportedAt).toLocaleDateString(getLocale(), { dateStyle: 'long' })
  return (
    <>
      <div className="flex flex-col gap-2">
        <DialogTitle className="text-lg leading-snug font-semibold">
          {m.home_import_title()}
        </DialogTitle>
        <DialogDescription>{m.home_import_body({ date })}</DialogDescription>
        {content.length > 0 && <p className="text-sm font-medium">{content.join(', ')}</p>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{m.shell_cancel()}</DialogClose>
        <Button disabled={run.isPending || isOffline} onClick={() => run.mutate(backup)}>
          {m.home_import_action()}
        </Button>
      </DialogFooter>
    </>
  )
}
