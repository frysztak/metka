import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { TagIcon } from 'lucide-react'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command'
import { getSizeName } from '@/lib/label/names'
import { matchesSearch } from '@/lib/text'
import { trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'

interface SearchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The open label is left out. */
  labelId: string
}

/** Opens another label by its name. */
export function SearchDialog({ open, onOpenChange, labelId }: SearchDialogProps) {
  const navigate = useNavigate()
  const { units } = useSettings().settings
  const labels = useQuery(trpc.labels.list.queryOptions({ sort: 'updated' }, { enabled: open }))
  const others = labels.data?.filter((label) => label.id !== labelId) ?? []
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={m.shortcuts_search()}
      description={m.editor_search_labels()}
    >
      <Command
        filter={(_value, search, keywords) => Number(matchesSearch(keywords?.[0] ?? '', search))}
      >
        <CommandInput placeholder={m.editor_search_labels()} />
        <CommandList>
          <CommandEmpty>
            {labels.isPending ? m.editor_loading() : m.editor_no_results()}
          </CommandEmpty>
          <CommandGroup heading={m.nav_labels()}>
            {others.map((label) => (
              <CommandItem
                key={label.id}
                value={label.id}
                keywords={[label.name]}
                onSelect={() => {
                  onOpenChange(false)
                  void navigate({ to: '/labels/$labelId', params: { labelId: label.id } })
                }}
              >
                <TagIcon />
                <span className="truncate">{label.name}</span>
                <CommandShortcut className="tracking-normal whitespace-nowrap">
                  {getSizeName(label, units)}
                </CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
