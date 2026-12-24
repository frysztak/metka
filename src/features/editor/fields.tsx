/** Form controls of the properties panel, sized for the mouse on desktop and for fingers below. */
import { type ComponentProps, type ReactNode, useId, useState } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatLength, formatNumber, parseLength, roundMm } from '@/lib/label'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { formatShortcut, type ShortcutId } from './shortcuts'

interface IconButtonProps extends ComponentProps<typeof Button> {
  label: string
  icon: LucideIcon
  shortcut?: ShortcutId
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right'
}

/** The label is announced, and shown when hovering. */
export function IconButton({
  label,
  icon: Icon,
  shortcut,
  tooltipSide = 'bottom',
  children,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
            <Icon strokeWidth={1.75} />
            {children}
          </Button>
        }
      />
      <TooltipContent side={tooltipSide}>
        {label}
        {shortcut && <Kbd>{formatShortcut(shortcut)}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

/** A control with its caption above. For anything but a single input use `Group`. */
export function Field(props: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={props.htmlFor} className="text-[13px] font-medium">
        {props.label}
      </label>
      {props.children}
    </div>
  )
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[13px] font-medium">{label}</span>
      {children}
    </div>
  )
}

export interface NumberInputProps {
  /** `undefined`: the selected elements have different values. */
  value: number | undefined
  onChange: (value: number) => void
  format: (value: number) => string
  /** `null` if it is not a number. */
  parse: (text: string) => number | null
  min?: number
  max?: number
  /** Added by the arrow keys; ten times as much with Shift. */
  step: number
  id?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
}

/** Takes effect on Enter or when leaving the field; Escape restores the value. */
export function NumberInput(props: NumberInputProps) {
  const { value, onChange, format, parse, step } = props
  const { min = -Infinity, max = Infinity } = props
  const [draft, setDraft] = useState<string | null>(null)
  const shown = value === undefined ? '' : format(value)

  const apply = (text: string) => {
    const parsed = parse(text)
    // Leaving a field alone must not round its value to what is displayed.
    if (parsed === null || text === shown) return
    onChange(Math.min(Math.max(parsed, min), max))
  }

  return (
    <Input
      id={props.id}
      aria-label={props['aria-label']}
      disabled={props.disabled}
      inputMode="decimal"
      autoComplete="off"
      value={draft ?? shown}
      placeholder={value === undefined ? m.editor_mixed() : undefined}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null) apply(draft)
        setDraft(null)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          if (draft !== null) apply(draft)
          setDraft(null)
        } else if (event.key === 'Escape' && draft !== null) {
          event.stopPropagation()
          setDraft(null)
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const current = draft === null ? value : (parse(draft) ?? value)
          if (current === undefined) return
          const change = (event.key === 'ArrowUp' ? step : -step) * (event.shiftKey ? 10 : 1)
          onChange(Math.min(Math.max(roundMm(current + change), min), max))
          setDraft(null)
        }
      }}
      className={cn('shadow-none max-lg:h-11', props.className)}
    />
  )
}

export function parseNumber(text: string): number | null {
  const match = /^\s*(-?\d*[.,]?\d+)\s*(?:pt|°|%|em)?\s*$/i.exec(text)
  return match?.[1] ? Number(match[1].replace(',', '.')) : null
}

interface PlainNumberProps extends Omit<NumberInputProps, 'format' | 'parse' | 'step'> {
  /** Shown after the number, e.g. ` pt`. */
  suffix?: string
  step?: number
  /** Only whole numbers. */
  integer?: boolean
}

export function PlainNumberInput({
  suffix = '',
  step = 1,
  integer = false,
  ...props
}: PlainNumberProps) {
  return (
    <NumberInput
      {...props}
      step={step}
      format={(value) => formatNumber(value, getLocale()) + suffix}
      parse={(text) => {
        const value = parseNumber(text)
        return value === null || !integer ? value : Math.round(value)
      }}
    />
  )
}

/** Millimetres, shown and typed in the unit the user prefers. */
export function LengthInput(props: Omit<NumberInputProps, 'format' | 'parse' | 'step'>) {
  const { units } = useSettings().settings
  return (
    <NumberInput
      {...props}
      step={units === 'mm' ? 0.1 : 0.254}
      format={(value) => formatLength(value, units, getLocale())}
      parse={(text) => {
        const value = parseLength(text, units)
        return value === null ? null : roundMm(value)
      }}
    />
  )
}

/** Length with a letter in front, for position and size. */
export function InsetLengthInput({
  letter,
  ...props
}: Omit<NumberInputProps, 'format' | 'parse' | 'step'> & { letter: string }) {
  return (
    <div className="relative" title={props['aria-label']}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center font-mono text-[13px] text-muted-foreground"
      >
        {letter}
      </span>
      <LengthInput
        {...props}
        className="h-8.5 rounded-sm border-transparent bg-muted pl-7 font-mono md:text-[13px] dark:bg-muted"
      />
    </div>
  )
}

export interface ChoiceOption<Value extends string> {
  value: Value
  label: string
  /** How the option looks in the list, e.g. in its own font. */
  render?: ReactNode
}

interface ChoiceProps<Value extends string> {
  id?: string
  'aria-label'?: string
  /** `undefined`: the selected elements have different values. */
  value: Value | undefined
  options: readonly ChoiceOption<Value>[]
  onChange: (value: Value) => void
  /** The option pointed at in the open list; `null` when there is none any more. */
  onPreview?: (value: Value | null) => void
  disabled?: boolean
  className?: string
}

/** For `Select`: reports the option the user points at, by mouse or keyboard. */
export function getPreviewProps<Value extends string>(
  onPreview: ((value: Value | null) => void) | undefined,
): Pick<ComponentProps<typeof Select<Value>>, 'onItemHighlighted' | 'onOpenChange'> {
  if (!onPreview) return {}
  return {
    // `none`: the list has just been opened or closed, nobody has pointed at anything.
    onItemHighlighted: (value, { reason }) =>
      onPreview(value === undefined || reason === 'none' ? null : value),
    onOpenChange: (isOpen) => {
      if (!isOpen) onPreview(null)
    },
  }
}

export function Choice<Value extends string>(props: ChoiceProps<Value>) {
  const { options, onChange } = props
  return (
    <Select
      items={options}
      value={props.value ?? null}
      onValueChange={(value) => {
        if (value !== null) onChange(value)
      }}
      disabled={props.disabled}
      {...getPreviewProps(props.onPreview)}
    >
      <SelectTrigger
        id={props.id}
        aria-label={props['aria-label']}
        className={cn('w-full min-w-0 shadow-none max-lg:h-11!', props.className)}
      >
        <SelectValue placeholder={m.editor_mixed()} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} className="max-lg:min-h-11">
            {option.render ?? option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function ChoiceField<Value extends string>({
  label,
  ...props
}: ChoiceProps<Value> & { label: string }) {
  const id = useId()
  return (
    <Field label={label} htmlFor={id}>
      <Choice {...props} id={id} />
    </Field>
  )
}

interface SegmentsProps<Value extends string> {
  'aria-label': string
  value: Value | undefined
  options: readonly { value: Value; label: string; icon?: LucideIcon }[]
  onChange: (value: Value) => void
  disabled?: boolean
}

/** Single choice from a few options, shown as icons if there are any. */
export function Segments<Value extends string>(props: SegmentsProps<Value>) {
  const { options, onChange } = props
  return (
    <RadioGroup
      aria-label={props['aria-label']}
      value={props.value ?? null}
      disabled={props.disabled}
      onValueChange={(value) => {
        if (value !== null) onChange(value)
      }}
      className="grid w-full min-w-0 auto-cols-fr grid-flow-col rounded-md bg-muted p-[3px] data-disabled:opacity-50"
    >
      {options.map(({ value, label, icon: Icon }) => (
        <Radio.Root
          key={value}
          value={value}
          aria-label={Icon ? label : undefined}
          title={Icon ? label : undefined}
          className="flex h-7.5 cursor-default items-center justify-center rounded-sm px-2 text-[13px] text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-background data-checked:font-medium data-checked:text-foreground data-checked:shadow-xs max-lg:h-11"
        >
          {Icon ? <Icon className="size-4" strokeWidth={1.75} /> : label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

export function SwitchField(props: {
  label: string
  description?: string
  /** `undefined`: the selected elements have different values. */
  checked: boolean | undefined
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-3 max-lg:min-h-11">
      <label htmlFor={id} className="flex flex-col gap-0.5 text-[13px] font-medium">
        {props.label}
        {props.description && (
          <span className="font-normal text-muted-foreground">{props.description}</span>
        )}
      </label>
      <Switch
        id={id}
        checked={props.checked ?? false}
        className="max-lg:after:-inset-y-3.5"
        onCheckedChange={props.onChange}
      />
    </div>
  )
}
