import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { LabelCard, type LabelSummary } from './label-card'
import { type LabelSort, labelSorts } from './label-sort'

export const cardGrid =
  'grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] md:gap-4'

interface LabelGridProps {
  labels: readonly LabelSummary[]
  /** Phones show only the first two, as a taste of "See all". */
  isPreview?: boolean
}

export function LabelGrid({ labels, isPreview = false }: LabelGridProps) {
  return (
    <ul className={cn(cardGrid, isPreview && 'max-md:[&>li:nth-child(n+3)]:hidden')}>
      {labels.map((label) => (
        <li key={label.id} className="min-w-0">
          <LabelCard label={label} />
        </li>
      ))}
    </ul>
  )
}

const sortNames: Record<LabelSort, () => string> = {
  updated: m.home_sort_updated,
  name: m.home_sort_name,
}

interface SortMenuProps {
  value: LabelSort
  onValueChange: (sort: LabelSort) => void
  className?: string
}

export function SortMenu({ value, onValueChange, className }: SortMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            aria-label={`${m.home_sort()}: ${sortNames[value]()}`}
            className={cn(
              'h-8 pointer-coarse:h-11 px-2.5 text-[13px] font-normal shadow-none',
              className,
            )}
          />
        }
      >
        {sortNames[value]()}
        <ChevronDownIcon className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-50 rounded-lg">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(sort: LabelSort) => onValueChange(sort)}
        >
          {labelSorts.map((sort) => (
            <DropdownMenuRadioItem
              key={sort}
              value={sort}
              closeOnClick
              className="h-8.5 pl-2.5 text-[13px] pointer-coarse:h-11"
            >
              {sortNames[sort]()}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
