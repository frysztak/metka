import { type RefObject, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { getIconName, getIconSearchText } from '@/lib/label/icon-names'
import { iconCatalogue, type IconGroup, iconGroups } from '@/lib/label/icons'
import { matchesSearch } from '@/lib/text'
import { m } from '@/paraglide/messages'
import { useMediaQuery } from '../context'
import { IconGraphic } from '../panels/type-fields'
import { DialogFrame } from './dialog-frame'

interface IconDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Icon to mark as the current one. */
  current?: string
  onPick: (icon: string) => void
}

const groupNames: Record<IconGroup, () => string> = {
  symbols: m.editor_icons_symbols,
  kitchen: m.editor_icons_kitchen,
  home: m.editor_icons_home,
  tech: m.editor_icons_tech,
  shipping: m.editor_icons_shipping,
  people: m.editor_icons_people,
  nature: m.editor_icons_nature,
}

export function IconDialog({ open, onOpenChange, current, onPick }: IconDialogProps) {
  const search = useRef<HTMLInputElement>(null)
  // On touch screens the keyboard would cover the icons.
  const isTouch = useMediaQuery('(pointer: coarse)')
  return (
    <DialogFrame
      open={open}
      onOpenChange={onOpenChange}
      title={m.editor_icons_title()}
      className="h-150 sm:max-w-140"
      initialFocus={isTouch ? undefined : search}
    >
      <IconGrid searchRef={search} current={current} onPick={onPick} />
    </DialogFrame>
  )
}

function IconGrid(
  props: Pick<IconDialogProps, 'current' | 'onPick'> & {
    searchRef: RefObject<HTMLInputElement | null>
  },
) {
  const { searchRef, current, onPick } = props
  const [search, setSearch] = useState('')
  const groups = iconGroups
    .map((group) => ({
      group,
      icons: iconCatalogue.filter(
        ({ id, group: own }) =>
          own === group && matchesSearch(`${getIconSearchText(id)} ${groupNames[group]()}`, search),
      ),
    }))
    .filter(({ icons }) => icons.length > 0)
  return (
    <div className="flex flex-col gap-4 px-6 py-5">
      <Input
        ref={searchRef}
        type="search"
        value={search}
        placeholder={m.editor_icons_search()}
        aria-label={m.editor_icons_search()}
        onChange={(event) => setSearch(event.target.value)}
        className="max-lg:h-11"
      />
      {groups.length === 0 && (
        <p className="text-sm text-muted-foreground">{m.editor_no_results()}</p>
      )}
      {groups.map(({ group, icons }) => (
        <section key={group} className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{groupNames[group]()}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1">
            {icons.map(({ id }) => (
              <button
                key={id}
                type="button"
                aria-label={getIconName(id) ?? id}
                title={getIconName(id) ?? id}
                aria-pressed={id === current}
                onClick={() => onPick(id)}
                className="flex h-11 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                <IconGraphic icon={id} className="size-5.5" />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
