import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckIcon, FolderIcon, FolderMinusIcon, PlusIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { DialogCloseButton } from '@/components/layout/close-button'
import { createRunOnce } from '@/components/layout/run-once'
import { showMutationError } from '@/components/layout/server-connection'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'
import { refreshLabels } from './create-label'
import { type Folder, NewFolderDialog } from './folder-dialogs'

interface MoveDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: { id: string; name: string; folderId: string | null }
}

/** "Move to folder": a list instead of a submenu, which would not fit on phones. */
export function MoveDialog({ open, onOpenChange, label }: MoveDialogProps) {
  const [isNaming, setIsNaming] = useState(false)
  const [moveOnce] = useState(createRunOnce)
  const folders = useQuery(trpc.folders.list.queryOptions())
  const move = useMutation(
    trpc.labels.move.mutationOptions({
      onSuccess: () => {
        refreshLabels()
        onOpenChange(false)
      },
      onError: showMutationError,
    }),
  )
  const moveTo = (folder: Folder | null) => {
    if (label.folderId === (folder?.id ?? null)) {
      onOpenChange(false)
      return
    }
    void moveOnce(async () => {
      await move.mutateAsync({ id: label.id, folderId: folder?.id ?? null })
      toast.success(folder ? m.home_moved({ folder: folder.name }) : m.home_moved_out())
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="gap-4">
        <div className="flex min-w-0 flex-col gap-1 pr-8">
          <DialogTitle className="text-lg leading-snug font-semibold">{m.home_move()}</DialogTitle>
          <DialogDescription className="truncate">{label.name}</DialogDescription>
        </div>
        <ul className="-mx-2 flex max-h-72 flex-col gap-0.5 overflow-y-auto p-0.5">
          <FolderRow
            icon={<FolderMinusIcon strokeWidth={1.75} />}
            name={m.home_no_folder()}
            isCurrent={label.folderId === null}
            onClick={() => moveTo(null)}
          />
          {folders.data?.folders.map((folder) => (
            <FolderRow
              key={folder.id}
              icon={<FolderIcon strokeWidth={1.75} />}
              name={folder.name}
              isCurrent={label.folderId === folder.id}
              onClick={() => moveTo(folder)}
            />
          ))}
          <FolderRow
            icon={<PlusIcon strokeWidth={1.75} />}
            name={m.home_new_folder()}
            isCurrent={false}
            onClick={() => setIsNaming(true)}
          />
        </ul>
        <DialogCloseButton />
        <NewFolderDialog open={isNaming} onOpenChange={setIsNaming} onCreated={moveTo} />
      </DialogContent>
    </Dialog>
  )
}

interface FolderRowProps {
  icon: ReactNode
  name: string
  isCurrent: boolean
  onClick: () => void
}

function FolderRow({ icon, name, isCurrent, onClick }: FolderRowProps) {
  return (
    <li>
      <button
        type="button"
        aria-current={isCurrent ? 'true' : undefined}
        onClick={onClick}
        className="flex h-10 pointer-coarse:h-11 w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0"
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {isCurrent && <CheckIcon />}
      </button>
    </li>
  )
}
