import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
} from '@/components/ui/select'
import type { LabelDefinition } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import type { DriverCapabilities } from '@/lib/printing'
import { trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { CustomRollDialog } from './custom-roll-dialog'
import {
  fitsPrinter,
  getRollKey,
  getRollPresets,
  type LoadedRoll,
  type Roll,
  toRoll,
} from './rolls'
import { getRollName } from './texts'

const NONE = 'none'
const CUSTOM = 'custom'

interface RollSelectProps {
  id?: string
  loaded: LoadedRoll
  capabilities: DriverCapabilities | null
  onChange: (roll: Roll | null) => void
  /** Label about to be printed; its size stands in for a roll that was never chosen. */
  label?: LabelDefinition
}

/** Which labels are in the printer. Read-only when the printer reports that itself. */
export function RollSelect({ id, loaded, capabilities, onChange, label }: RollSelectProps) {
  const { settings } = useSettings()
  const { units } = settings
  const saved = useQuery(trpc.sizes.list.queryOptions())
  const [isCustomOpen, setIsCustomOpen] = useState(false)
  const { roll, isDetected } = loaded

  const presets = getRollPresets(capabilities)
  const featured = presets.filter((preset) => preset.featured).map(toRoll)
  const own = (saved.data ?? [])
    .map((size) => toRoll(size.label))
    .filter((size) => fitsPrinter(size, capabilities))
  const others = presets.filter((preset) => !preset.featured).map(toRoll)
  const known = [...featured, ...own, ...others]
  const current =
    roll && !known.some((other) => getRollKey(other) === getRollKey(roll)) ? [roll] : []
  const byKey = new Map([...current, ...known].map((value) => [getRollKey(value), value]))
  // The same size can be a preset and saved by the user, but may only be listed once.
  const listed = new Set<string>()
  const unique = (rolls: Roll[]) =>
    rolls.filter((value) => {
      const key = getRollKey(value)
      if (listed.has(key)) return false
      listed.add(key)
      return true
    })
  const groups = [
    { name: null, rolls: unique([...current, ...featured]) },
    { name: m.print_roll_group_saved(), rolls: unique(own) },
    { name: m.print_roll_group_more(), rolls: unique(others) },
  ].filter((group) => group.rolls.length > 0)

  const emptyText = label
    ? m.print_roll_same_as_label({ size: getSizeName(label, units) })
    : m.print_roll_not_set()

  const change = (value: string | null) => {
    if (value === CUSTOM) setIsCustomOpen(true)
    else if (value === NONE) onChange(null)
    else if (value !== null) onChange(byKey.get(value) ?? null)
  }

  return (
    <>
      <Select value={roll ? getRollKey(roll) : NONE} onValueChange={change} readOnly={isDetected}>
        <SelectTrigger id={id} className="h-9.5! w-full px-3 max-md:h-11!">
          <span className="min-w-0 flex-1 truncate text-left">
            {roll ? getRollName(roll, units) : emptyText}
          </span>
          {isDetected && (
            <span className="text-xs text-muted-foreground">{m.print_roll_detected()}</span>
          )}
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className="max-h-80">
          <SelectGroup>
            <SelectItem value={NONE} className="pointer-coarse:min-h-11">
              {emptyText}
            </SelectItem>
            <SelectItem value={CUSTOM} className="pointer-coarse:min-h-11">
              {m.print_roll_custom()}
            </SelectItem>
          </SelectGroup>
          {groups.map((group) => (
            <SelectGroup key={group.name ?? ''}>
              <SelectSeparator />
              {group.name && <SelectLabel>{group.name}</SelectLabel>}
              {group.rolls.map((value) => (
                <SelectItem
                  key={getRollKey(value)}
                  value={getRollKey(value)}
                  className="pointer-coarse:min-h-11"
                >
                  {getRollName(value, units)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <CustomRollDialog
        open={isCustomOpen}
        onOpenChange={setIsCustomOpen}
        initial={roll}
        capabilities={capabilities}
        onSubmit={onChange}
      />
    </>
  )
}
