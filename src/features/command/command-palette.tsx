import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  FolderOpenIcon,
  LayoutGridIcon,
  type LucideIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  PrinterIcon,
  RulerIcon,
  SlidersVerticalIcon,
  SunIcon,
  TagIcon,
} from 'lucide-react'
import { useState } from 'react'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useCreateLabel } from '@/features/home/create-label'
import { filterTemplates } from '@/features/templates/filter-templates'
import { getSizeName } from '@/lib/label/names'
import { matchesSearch } from '@/lib/text'
import { setTheme } from '@/lib/theme'
import { trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { useAppActions } from './app-actions-context'

const MAX_RESULTS = 8
const RECENT_LABELS = 5

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Finds labels and templates, and runs commands (⌘K / Ctrl+K). */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[12dvh] translate-y-0 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">{m.command_title()}</DialogTitle>
        <Commands onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

interface PaletteItem {
  id: string
  label: string
  icon: LucideIcon
  detail?: string
  disabled?: boolean
  run: () => void
}

/** Mounted with every opening, so it starts empty. */
function Commands({ onDone }: { onDone: () => void }) {
  const [search, setSearch] = useState('')
  const navigate = useNavigate()
  const { settings } = useSettings()
  const { pickFile, openSizeDialog } = useAppActions()
  const { isDisabled, createDefault, createFromTemplate } = useCreateLabel()
  const list = useQuery(trpc.labels.list.queryOptions())

  const query = search.trim()
  const matches = (item: PaletteItem) => matchesSearch(item.label, query)

  const labels = (list.data ?? [])
    .filter((label) => matchesSearch(label.name, query))
    .slice(0, query ? MAX_RESULTS : RECENT_LABELS)
    .map((label): PaletteItem => ({
      id: `label-${label.id}`,
      label: label.name,
      icon: TagIcon,
      detail: getSizeName(label, settings.units),
      run: () => void navigate({ to: '/labels/$labelId', params: { labelId: label.id } }),
    }))
  const templates = query
    ? filterTemplates({ search: query })
        .slice(0, MAX_RESULTS)
        .map((template): PaletteItem => ({
          id: `template-${template.id}`,
          label: template.name(),
          icon: LayoutGridIcon,
          detail: getSizeName(template.getDocument().label, settings.units),
          disabled: isDisabled,
          run: () => createFromTemplate(template),
        }))
    : []
  const actions: PaletteItem[] = [
    {
      id: 'new-label',
      label: m.action_new_label(),
      icon: PlusIcon,
      disabled: isDisabled,
      run: createDefault,
    },
    {
      id: 'custom-size',
      label: m.command_custom_size(),
      icon: RulerIcon,
      disabled: isDisabled,
      run: openSizeDialog,
    },
    {
      id: 'open-file',
      label: m.home_open_file(),
      icon: FolderOpenIcon,
      disabled: isDisabled,
      run: pickFile,
    },
    {
      id: 'theme-light',
      label: m.command_theme_light(),
      icon: SunIcon,
      run: () => setTheme('light'),
    },
    {
      id: 'theme-dark',
      label: m.command_theme_dark(),
      icon: MoonIcon,
      run: () => setTheme('dark'),
    },
    {
      id: 'theme-system',
      label: m.command_theme_system(),
      icon: MonitorIcon,
      run: () => setTheme('system'),
    },
  ]
  const pages: PaletteItem[] = [
    {
      id: 'go-labels',
      label: m.nav_labels(),
      icon: TagIcon,
      run: () => void navigate({ to: '/' }),
    },
    {
      id: 'go-templates',
      label: m.nav_templates(),
      icon: LayoutGridIcon,
      run: () => void navigate({ to: '/templates' }),
    },
    {
      id: 'go-printers',
      label: m.nav_printers(),
      icon: PrinterIcon,
      run: () => void navigate({ to: '/printers' }),
    },
    {
      id: 'go-settings',
      label: m.nav_settings(),
      icon: SlidersVerticalIcon,
      run: () => void navigate({ to: '/settings' }),
    },
  ]

  const groups = [
    { heading: query ? m.home_labels() : m.home_recent(), items: labels },
    { heading: m.nav_templates(), items: templates },
    { heading: m.command_actions(), items: actions.filter(matches) },
    { heading: m.command_go_to(), items: pages.filter(matches) },
  ].filter((group) => group.items.length > 0)

  return (
    // Filtered here: cmdk's own search ignores diacritics and would reorder the groups.
    <Command
      shouldFilter={false}
      label={m.command_title()}
      className="p-1 pointer-coarse:[&_[data-slot=input-group]]:h-11!"
    >
      <CommandInput
        value={search}
        onValueChange={setSearch}
        placeholder={m.command_placeholder()}
        maxLength={200}
      />
      <CommandList className="mt-1 max-h-[min(26rem,60dvh)]" label={m.command_title()}>
        <CommandEmpty>{m.command_empty()}</CommandEmpty>
        {groups.map((group) => (
          <CommandGroup key={group.heading} heading={group.heading}>
            {group.items.map(({ id, label, icon: Icon, detail, disabled, run }) => (
              <CommandItem
                key={id}
                value={id}
                disabled={disabled ?? false}
                className="h-9 pointer-coarse:h-11"
                onSelect={() => {
                  onDone()
                  run()
                }}
              >
                <Icon strokeWidth={1.75} className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {detail && (
                  <span data-slot="command-shortcut" className="text-xs text-muted-foreground">
                    {detail}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  )
}
