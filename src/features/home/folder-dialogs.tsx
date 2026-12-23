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

interface FolderNameMutation {
  error: { data?: { code?: string } | null } | null
  variables: { name: string } | undefined
}

/** The server knows about folders that were made elsewhere; this list may not yet. */
const isConflict = (error: FolderNameMutation['error']) => error?.data?.code === 'CONFLICT'

/** Why the server has refused this name, until another one is typed. */
function getConflict({ error, variables }: FolderNameMutation, name: string) {
  return isConflict(error) && variables && foldText(variables.name) === foldText(name)
    ? m.home_folder_exists()
    : undefined
}

function handleNameError(error: NonNullable<FolderNameMutation['error']>) {
  if (isConflict(error)) refreshLabels()
  else showMutationError(error)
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
      onError: handleNameError,
    }),
  )
  return (
    <NameDialog
      open={open}
      onOpenChange={(isOpen) => {
        create.reset()
        onOpenChange(isOpen)
      }}
      title={m.home_new_folder()}
      fieldLabel={m.home_folder_name()}
      submitLabel={m.home_create()}
      isPending={create.isPending}
      validate={(name) => checkName(name) ?? getConflict(create, name)}
      onSubmit={(name) => create.mutateAsync({ name })}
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
      onError: handleNameError,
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
            className="h-8.5 gap-2.5 px-2.5 text-[13px] pointer-coarse:h-11"
            disabled={isOffline}
            onClick={() => setDialog('rename')}
          >
            <PencilIcon strokeWidth={1.75} />
            {m.home_rename()}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="h-8.5 gap-2.5 px-2.5 text-[13px] pointer-coarse:h-11"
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
        onOpenChange={(open) => {
          if (open) return
          rename.reset()
          close()
        }}
        title={m.home_rename_folder()}
        fieldLabel={m.home_folder_name()}
        submitLabel={m.home_save()}
        initialName={folder.name}
        isPending={rename.isPending}
        validate={(name) => checkName(name, folder.id) ?? getConflict(rename, name)}
        onSubmit={(name) => rename.mutateAsync({ id: folder.id, name })}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && close()}
        title={m.home_delete_folder_title({ name: folder.name })}
        body={m.home_delete_folder_body()}
        confirmLabel={m.home_delete_folder()}
        isPending={remove.isPending}
        onConfirm={() => remove.mutateAsync({ id: folder.id })}
      />
    </>
  )
}
