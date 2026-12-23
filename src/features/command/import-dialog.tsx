import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { createRunOnce } from '@/components/layout/run-once'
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
import { Progress } from '@/components/ui/progress'
import { type BackupProgress, importBackup } from '@/lib/backup'
import type { BackupFile } from '@/lib/label'
import { queryClient, trpcClient } from '@/lib/trpc'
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
  const [isRunning, setIsRunning] = useState(false)
  if (backup && backup !== shown) setShown(backup)
  return (
    <Dialog
      open={backup !== null}
      // Importing is stopped with the button, not by a click next to the dialog.
      onOpenChange={(open) => !open && !isRunning && onClose()}
    >
      <DialogContent showCloseButton={false}>
        {shown && (
          <ImportSteps key={shown.exportedAt} backup={shown} onRunningChange={setIsRunning} />
        )}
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

interface ImportStepsProps {
  backup: BackupFile
  onRunningChange: (isRunning: boolean) => void
}

function ImportSteps({ backup, onRunningChange }: ImportStepsProps) {
  const isOffline = useIsOffline()
  const [importOnce] = useState(createRunOnce)
  const abort = useRef<AbortController>(null)
  const [progress, setProgress] = useState<BackupProgress | null>(null)
  const run = useMutation({
    mutationFn: (signal: AbortSignal) =>
      importBackup(trpcClient.backup, backup, { signal, onProgress: setProgress }),
    onMutate: () => onRunningChange(true),
    onError: (error, signal) => {
      if (!signal.aborted) showMutationError(error)
    },
    onSettled: () => {
      onRunningChange(false)
      // After a failure too, because a part may have been added.
      void queryClient.invalidateQueries()
    },
  })
  const start = () =>
    importOnce(() => {
      abort.current = new AbortController()
      return run.mutateAsync(abort.current.signal)
    })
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
        <DialogFooter className="pointer-coarse:*:min-h-11">
          <DialogClose render={<Button />}>{m.home_import_close()}</DialogClose>
        </DialogFooter>
      </>
    )
  }

  const content = describe({
    labels: backup.labelCount,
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
        {run.isPending && progress && (
          <div className="flex flex-col gap-2 pt-2">
            <Progress
              aria-label={m.home_import_action()}
              value={progress.done}
              max={Math.max(progress.total, 1)}
            />
            <p className="text-[13px] text-muted-foreground tabular-nums">
              {m.backup_progress({ done: progress.done, total: progress.total })}
            </p>
          </div>
        )}
        {run.isError && (
          <p role="alert" className="text-sm text-destructive">
            {m.backup_import_interrupted()}
          </p>
        )}
      </div>
      <DialogFooter className="pointer-coarse:*:min-h-11">
        {run.isPending ? (
          <Button variant="outline" onClick={() => abort.current?.abort()}>
            {m.shell_cancel()}
          </Button>
        ) : (
          <DialogClose render={<Button variant="outline" />}>{m.shell_cancel()}</DialogClose>
        )}
        <Button disabled={run.isPending || isOffline} onClick={start}>
          {m.home_import_action()}
        </Button>
      </DialogFooter>
    </>
  )
}
