import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import type { MediaType } from '@/lib/label'

export function MediaTypeSelect(props: {
  id: string
  value: MediaType
  options: readonly MediaType[]
  onChange: (value: MediaType) => void
  getName: (value: MediaType) => string
}) {
  const { id, value, options, onChange, getName } = props
  return (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger id={id} className="w-full px-3 max-md:h-11!">
        <span className="min-w-0 flex-1 truncate text-left">{getName(value)}</span>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option} value={option} className="pointer-coarse:min-h-11">
            {getName(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
