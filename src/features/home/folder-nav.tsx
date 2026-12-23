import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { FolderIcon, type LucideIcon, PlusIcon, TagsIcon } from 'lucide-react'
import { useState } from 'react'
import { useIsOffline } from '@/components/layout/server-connection'
import { chipClass } from '@/features/templates/category-chips'
import { trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'
import { ALL_LABELS, UNFILED } from './folder-filter'
import { FolderMenu, NewFolderDialog } from './folder-dialogs'

/** Sidebar on Home: folders with the number of their labels. */
export function FolderNav({ folder }: { folder: string | undefined }) {
  const { data } = useQuery(trpc.folders.list.queryOptions())
  const navigate = useNavigate()
  if (!data || (data.totalCount === 0 && data.folders.length === 0)) return null

  return (
    <section aria-label={m.home_folders()} className="flex flex-col gap-0.5">
      <h2 className="mx-2.5 mt-5 mb-1.5 text-xs font-medium text-muted-foreground">
        {m.home_folders()}
      </h2>
      <FolderLink
        icon={TagsIcon}
        id={ALL_LABELS}
        name={m.home_all_labels()}
        count={data.totalCount}
      />
      {data.folders.map((row) => (
        <div key={row.id} className="group/folder relative">
          <FolderLink
            icon={FolderIcon}
            id={row.id}
            name={row.name}
            count={row.labelCount}
            hasMenu
          />
          <FolderMenu
            folder={row}
            // Takes the place of the number.
            className="absolute top-0.75 right-1 size-7 opacity-0 pointer-coarse:top-0 pointer-coarse:right-0 pointer-coarse:size-11 group-focus-within/folder:opacity-100 group-hover/folder:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
            onDeleted={() => {
              if (folder === row.id) void navigate({ to: '/', replace: true })
            }}
          />
        </div>
      ))}
      {data.folders.length > 0 && data.unfiledCount > 0 && (
        <FolderLink
          icon={FolderIcon}
          id={UNFILED}
          name={m.home_no_folder()}
          count={data.unfiledCount}
        />
      )}
      <NewFolderButton className="flex h-8.5 pointer-coarse:h-11 items-center gap-2.5 rounded-sm px-2.5 text-left text-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 [&_svg]:size-4" />
    </section>
  )
}

interface FolderLinkProps {
  icon: LucideIcon
  id: string
  name: string
  count: number
  hasMenu?: boolean
}

function FolderLink({ icon: Icon, id, name, count, hasMenu = false }: FolderLinkProps) {
  return (
    <Link
      to="/"
      search={{ folder: id }}
      className="flex h-8.5 pointer-coarse:h-11 items-center gap-2.5 rounded-sm px-2.5 text-sm text-subtle-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span
        aria-label={m.home_label_count({ count })}
        className={
          hasMenu
            ? 'text-xs font-normal text-muted-foreground group-focus-within/folder:opacity-0 group-hover/folder:opacity-0 pointer-coarse:mr-9 pointer-coarse:opacity-100!'
            : 'text-xs font-normal text-muted-foreground'
        }
      >
        {count}
      </span>
    </Link>
  )
}

function NewFolderButton({ className }: { className: string }) {
  const [isOpen, setIsOpen] = useState(false)
  const isOffline = useIsOffline()
  return (
    <>
      <button
        type="button"
        disabled={isOffline}
        onClick={() => setIsOpen(true)}
        className={className}
      >
        <PlusIcon className="size-4" strokeWidth={1.75} />
        {m.home_new_folder()}
      </button>
      <NewFolderDialog open={isOpen} onOpenChange={setIsOpen} />
    </>
  )
}

/** Phones have no sidebar and choose the folder above the list. */
export function FolderChips({ folder }: { folder: string }) {
  const { data } = useQuery(trpc.folders.list.queryOptions())
  if (!data) return null
  const items = [
    { id: ALL_LABELS, name: m.home_all_labels(), count: data.totalCount },
    ...data.folders.map((row) => ({ id: row.id, name: row.name, count: row.labelCount })),
    ...(data.folders.length > 0 && data.unfiledCount > 0
      ? [{ id: UNFILED, name: m.home_no_folder(), count: data.unfiledCount }]
      : []),
  ]
  return (
    <nav
      aria-label={m.home_folders()}
      className="-mx-4 flex gap-2 -my-1 overflow-x-auto px-4 py-2 [scrollbar-width:none] md:hidden"
    >
      {items.map((item) => (
        <Link
          key={item.id}
          to="/"
          search={{ folder: item.id }}
          replace
          className={chipClass(item.id === folder)}
        >
          {item.name}
          <span aria-label={m.home_label_count({ count: item.count })} className="opacity-70">
            {item.count}
          </span>
        </Link>
      ))}
      <NewFolderButton className={chipClass(false)} />
    </nav>
  )
}
