import { useMutation, useQuery } from '@tanstack/react-query'
import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { NameDialog } from '@/components/layout/name-dialog'
import { showMutationError, useIsOffline } from '@/components/layout/server-connection'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { trpc } from '@/lib/trpc'
import { foldText } from '@/lib/text'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { ConfirmDialog } from './confirm-dialog'
import { refreshLabels } from './create-label'

export interface Folder {
  id: string
  name: string
}

function useFolderNameCheck() {
  const folders = useQuery(trpc.folders.list.queryOptions())
  return (name: string, except?: string) =>
    folders.data?.folders.some(
      (folder) => folder.id !== except && foldText(folder.name) === foldText(name),
    )
      ? m.home_folder_exists()
      : undefined
}

interface NewFolderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (folder: Folder) => void
}

export function NewFolderDialog({ open, onOpenChange, onCreated }: NewFolderDialogProps) {
  const checkName = useFolderNameCheck()
  const create = useMutation(
    trpc.folders.create.mutationOptions({
      onSuccess: (folder) => {
        refreshLabels()
        onOpenChange(false)
        onCreated?.(folder)
      },
      onError: showMutationError,
    }),
  )
  return (
    <NameDialog
      open={open}
      onOpenChange={onOpenChange}
      title={m.home_new_folder()}
      fieldLabel={m.home_folder_name()}
      submitLabel={m.home_create()}
      isPending={create.isPending}
      validate={(name) => checkName(name)}
      onSubmit={(name) => create.mutate({ name })}
    />
  )
}

interface FolderMenuProps {
  folder: Folder
  className?: string
  onDeleted: () => void
}

/** Rename and delete. */
export function FolderMenu({ folder, className, onDeleted }: FolderMenuProps) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const isOffline = useIsOffline()
  const checkName = useFolderNameCheck()
  const close = () => setDialog(null)
  const rename = useMutation(
    trpc.folders.rename.mutationOptions({
      onSuccess: () => {
        refreshLabels()
        close()
      },
      onError: showMutationError,
    }),
  )
  const remove = useMutation(
    trpc.folders.delete.mutationOptions({
      onSuccess: () => {
        close()
        onDeleted()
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
              variant="ghost"
              size="icon-sm"
              aria-label={m.home_actions({ name: folder.name })}
              className={cn('text-muted-foreground', className)}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-50 rounded-lg">
          <DropdownMenuItem
            className="h-8.5 gap-2.5 px-2.5 text-[13px]"
            disabled={isOffline}
            onClick={() => setDialog('rename')}
          >
            <PencilIcon strokeWidth={1.75} />
            {m.home_rename()}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="h-8.5 gap-2.5 px-2.5 text-[13px]"
            variant="destructive"
            disabled={isOffline}
            onClick={() => setDialog('delete')}
          >
            <Trash2Icon strokeWidth={1.75} />
            {m.home_delete()}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog
        open={dialog === 'rename'}
        onOpenChange={(open) => !open && close()}
        title={m.home_rename_folder()}
        fieldLabel={m.home_folder_name()}
        submitLabel={m.home_save()}
        initialName={folder.name}
        isPending={rename.isPending}
        validate={(name) => checkName(name, folder.id)}
        onSubmit={(name) => rename.mutate({ id: folder.id, name })}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && close()}
        title={m.home_delete_folder_title({ name: folder.name })}
        body={m.home_delete_folder_body()}
        confirmLabel={m.home_delete_folder()}
        isPending={remove.isPending}
        onConfirm={() => remove.mutate({ id: folder.id })}
      />
    </>
  )
}
