import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  CopyIcon,
  DownloadIcon,
  FolderIcon,
  type LucideIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { toast } from 'sonner'
import { NameDialog } from '@/components/layout/name-dialog'
import { focusPageTitle } from '@/components/layout/page-header'
import { createRunOnce } from '@/components/layout/run-once'
import { showMutationError, useIsOffline } from '@/components/layout/server-connection'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { ExportDialog } from '@/features/export/export-dialog'
import type { LabelShape } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import { labelThumbnailOptions } from '@/lib/labels'
import { trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { ConfirmDialog } from './confirm-dialog'
import { refreshLabels } from './create-label'
import { LabelThumbnail } from './label-thumbnail'
import { MoveDialog } from './move-dialog'
import { formatRelativeDay } from './relative-date'

export interface LabelSummary {
  id: string
  name: string
  folderId: string | null
  revision: number
  shape: LabelShape
  width: number
  height: number
  updatedAt: number
}

export function LabelCard({ label }: { label: LabelSummary }) {
  const { settings } = useSettings()
  const [now] = useState(() => Date.now())
  const edited = formatRelativeDay(label.updatedAt, now, getLocale())
  return (
    <article className="group/card relative">
      <Link
        to="/labels/$labelId"
        params={{ labelId: label.id }}
        // The second click of a double click on "Duplicate", whose menu has closed in between.
        onClick={(event) => event.detail > 1 && event.preventDefault()}
        className="flex flex-col gap-2 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:gap-2.5"
      >
        <LabelThumbnail label={label} />
        <span className="flex flex-col gap-0.5 max-md:pr-9">
          <span className="truncate text-sm font-medium">{label.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {getSizeName(label, settings.units)}
            {edited && <span className="max-md:hidden"> · {m.home_edited({ when: edited })}</span>}
          </span>
        </span>
      </Link>
      <LabelMenu label={label} />
    </article>
  )
}

function LabelMenu({ label }: { label: LabelSummary }) {
  const [dialog, setDialog] = useState<'rename' | 'move' | 'export' | 'delete' | null>(null)
  const [duplicateOnce] = useState(createRunOnce)
  const isOffline = useIsOffline()
  const close = () => setDialog(null)
  const rename = useMutation(
    trpc.labels.rename.mutationOptions({
      onSuccess: () => {
        refreshLabels()
        close()
      },
      onError: showMutationError,
    }),
  )
  const duplicate = useMutation(
    trpc.labels.duplicate.mutationOptions({
      onSuccess: (copy) => {
        refreshLabels()
        toast.success(m.home_duplicated({ name: copy.name }))
      },
      onError: showMutationError,
    }),
  )
  const remove = useMutation(
    trpc.labels.delete.mutationOptions({
      onSuccess: () => {
        close()
        focusPageTitle()
        refreshLabels()
      },
      onError: showMutationError,
    }),
  )

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={m.home_actions({ name: label.name })}
              // On the picture where the pointer can reveal it, next to the name on phones.
              className="absolute rounded-md shadow-none max-md:-right-2 max-md:-bottom-1 max-md:size-11 md:pointer-coarse:size-11 max-md:border-transparent max-md:bg-transparent md:top-2 md:right-2 md:opacity-0 md:group-focus-within/card:opacity-100 md:group-hover/card:opacity-100 md:aria-expanded:opacity-100 md:pointer-coarse:opacity-100 dark:bg-background dark:hover:bg-muted max-md:dark:border-transparent max-md:dark:bg-transparent"
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-50 rounded-lg shadow-lg">
          <Action
            icon={PencilIcon}
            label={m.home_rename()}
            disabled={isOffline}
            onClick={() => setDialog('rename')}
          />
          <Action
            icon={CopyIcon}
            label={m.home_duplicate()}
            disabled={isOffline || duplicate.isPending}
            onClick={() => void duplicateOnce(() => duplicate.mutateAsync({ id: label.id }))}
          />
          <Action
            icon={FolderIcon}
            label={m.home_move()}
            disabled={isOffline}
            onClick={() => setDialog('move')}
          />
          <Action icon={DownloadIcon} label={m.home_export()} onClick={() => setDialog('export')} />
          <DropdownMenuSeparator />
          <Action
            icon={Trash2Icon}
            label={m.home_delete()}
            variant="destructive"
            disabled={isOffline}
            onClick={() => setDialog('delete')}
          />
        </DropdownMenuContent>
      </DropdownMenu>

      <NameDialog
        open={dialog === 'rename'}
        onOpenChange={(open) => !open && close()}
        title={m.home_rename_title()}
        fieldLabel={m.home_name()}
        submitLabel={m.home_save()}
        initialName={label.name}
        isPending={rename.isPending}
        onSubmit={(name) => rename.mutateAsync({ id: label.id, name })}
      />
      <MoveDialog
        open={dialog === 'move'}
        onOpenChange={(open) => !open && close()}
        label={label}
      />
      <LabelExport label={label} open={dialog === 'export'} onClose={close} />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && close()}
        title={m.home_delete_title({ name: label.name })}
        body={m.home_delete_body()}
        confirmLabel={m.home_delete()}
        isPending={remove.isPending}
        onConfirm={() => remove.mutateAsync({ id: label.id })}
      />
    </>
  )
}

interface ActionProps {
  icon: LucideIcon
  label: string
  variant?: 'default' | 'destructive'
  disabled?: boolean
  onClick: () => void
}

function Action({ icon: Icon, label, ...item }: ActionProps) {
  return (
    <DropdownMenuItem className="h-8.5 gap-2.5 px-2.5 text-[13px] pointer-coarse:h-11" {...item}>
      <Icon strokeWidth={1.75} />
      {label}
    </DropdownMenuItem>
  )
}

/** The document is usually there already, from the thumbnail. */
function LabelExport(props: { label: LabelSummary; open: boolean; onClose: () => void }) {
  const { label, open, onClose } = props
  const { data, error } = useQuery({ ...labelThumbnailOptions(label), enabled: open })
  const loadError = open && !data ? error : null
  const handleError = useEffectEvent((cause: unknown) => {
    showMutationError(cause)
    onClose()
  })
  useEffect(() => {
    if (loadError) handleError(loadError)
  }, [loadError])

  const onOpenChange = (isOpen: boolean) => !isOpen && onClose()
  if (!data) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={false} className="sm:max-w-sm">
          <DialogTitle className="flex items-center gap-2.5">
            <Spinner aria-hidden="true" />
            {m.home_export_loading()}
          </DialogTitle>
          <DialogFooter className="pointer-coarse:*:min-h-11">
            <DialogClose render={<Button variant="outline" />}>{m.shell_cancel()}</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <ExportDialog
      open={open}
      onOpenChange={onOpenChange}
      label={{ name: label.name, document: data.document }}
    />
  )
}
