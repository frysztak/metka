import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'

interface SegmentedControlProps<Value extends string> {
  'aria-label': string
  value: Value
  onValueChange: (value: Value) => void
  options: readonly { value: Value; label: string }[]
  disabled?: boolean
}

/** Single choice from a few short options, e.g. theme or units. */
export function SegmentedControl<Value extends string>({
  options,
  onValueChange,
  ...props
}: SegmentedControlProps<Value>) {
  return (
    <RadioGroup
      {...props}
      onValueChange={(value: Value) => onValueChange(value)}
      className="grid auto-cols-fr grid-flow-col rounded-md bg-muted p-[3px] data-disabled:opacity-50"
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          className="flex h-7.5 cursor-default items-center justify-center rounded-sm px-2 text-[13px] text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-background data-checked:font-medium data-checked:text-foreground data-checked:shadow-xs pointer-coarse:h-11"
        >
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
