import { getCategoryName, templateCategories, type TemplateCategory } from '@/lib/label/templates'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

interface CategoryChipsProps {
  /** `undefined`: all. */
  value: TemplateCategory | undefined
  onValueChange: (value: TemplateCategory | undefined) => void
}

export function CategoryChips({ value, onValueChange }: CategoryChipsProps) {
  return (
    <fieldset
      aria-label={m.templates_categories()}
      // One line that scrolls on phones.
      className="flex min-w-0 gap-2 md:pointer-coarse:gap-y-3.5 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:-mb-1 max-md:py-2 max-md:[scrollbar-width:none] md:flex-wrap"
    >
      <Chip isActive={value === undefined} onClick={() => onValueChange(undefined)}>
        {m.templates_all()}
      </Chip>
      {templateCategories.map((category) => (
        <Chip key={category} isActive={value === category} onClick={() => onValueChange(category)}>
          {getCategoryName(category)}
        </Chip>
      ))}
    </fieldset>
  )
}

interface ChipProps {
  isActive: boolean
  onClick: () => void
  children: string
}

function Chip({ isActive, onClick, children }: ChipProps) {
  return (
    <button type="button" aria-pressed={isActive} onClick={onClick} className={chipClass(isActive)}>
      {children}
    </button>
  )
}

export const chipClass = (isActive: boolean) =>
  cn(
    // The hit area is larger than the chip on touch screens; scrolling rows need room for it.
    'relative pointer-coarse:after:absolute pointer-coarse:after:-inset-x-0.5 pointer-coarse:after:-inset-y-2 inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-8 md:text-[13px]',
    isActive
      ? 'border-primary bg-primary font-medium text-primary-foreground'
      : 'bg-background hover:bg-accent',
  )
