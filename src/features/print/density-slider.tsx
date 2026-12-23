import { useId } from 'react'
import { Slider } from '@/components/ui/slider'
import type { DriverCapabilities } from '@/lib/printing'
import { m } from '@/paraglide/messages'

const first = (next: number | readonly number[]) => (typeof next === 'number' ? next : next[0])

export function DensitySlider(props: {
  scale: NonNullable<DriverCapabilities['density']>
  value: number
  onChange: (value: number) => void
  /** When the user lets go. */
  onCommit?: (value: number) => void
  hint?: string
}) {
  const { scale, value, onChange, onCommit, hint } = props
  const id = useId()
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex justify-between text-[13px]">
        <span id={id} className="font-medium">
          {m.print_density()}
        </span>
        <span className="text-muted-foreground tabular-nums">
          {value} / {scale.max}
        </span>
      </div>
      <Slider
        aria-labelledby={id}
        min={scale.min}
        max={scale.max}
        step={1}
        value={[value]}
        onValueChange={(next) => onChange(first(next) ?? value)}
        onValueCommitted={(next) => onCommit?.(first(next) ?? value)}
        className="py-1"
      />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{m.print_density_lighter()}</span>
        <span>{m.print_density_darker()}</span>
      </div>
      {hint && <p className="text-[13px] leading-normal text-muted-foreground">{hint}</p>}
    </div>
  )
}
