/**
 * Form controls of the properties panel, sized for the mouse on desktop and for fingers below. They
 * show on the canvas what a value would look like before it is chosen, by running `onChange` in
 * `EditorStore.preview`. So `onChange` must only edit the document, or `hasPreview` be false.
 */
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
import { formatLength, formatNumber, MM_PER_INCH, parseLength, roundMm } from '@/lib/label'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { getHoverPreview, useEditorContext } from './context'
import type { EditorStore } from './model/store'
import { formatShortcut, type ShortcutId } from './shortcuts'

interface IconButtonProps extends Omit<ComponentProps<typeof Button>, 'onClick'> {
  label: string
  icon: LucideIcon
  shortcut?: ShortcutId
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right'
  /** The click is shown on the canvas in advance. Only if it does nothing but edit the document. */
  hasPreview?: boolean
  onClick?: () => void
}

/** The label is announced, and shown when hovering. */
export function IconButton({
  label,
  icon: Icon,
  shortcut,
  tooltipSide = 'bottom',
  hasPreview = false,
  children,
  ...props
}: IconButtonProps) {
  const { store } = useEditorContext()
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            {...getHoverPreview(store, hasPreview ? props.onClick : undefined)}
            {...props}
          >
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

/** Of the caption of a field, for controls that belong to it. */
export const getCaptionId = (id: string) => `${id}-caption`

/** A control with its caption above. For anything but a single input use `Group`. */
export function Field(props: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label
        id={getCaptionId(props.htmlFor)}
        htmlFor={props.htmlFor}
        className="text-[13px] font-medium"
      >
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
  /** Offered in a list next to the field. Any other value can be typed. */
  suggestions?: readonly number[]
  id?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
}

/**
 * What is typed is shown on the canvas at once. It takes effect on Enter or when leaving the field;
 * Escape restores the value.
 */
export function NumberInput(props: NumberInputProps) {
  const { value, onChange, format, parse, step } = props
  const { min = -Infinity, max = Infinity } = props
  const { store } = useEditorContext()
  /** `original`: what was shown before typing. The value itself may follow the preview. */
  const [draft, setDraft] = useState<{ text: string; original: string } | null>(null)
  const shown = value === undefined ? '' : format(value)

  /** `null` if there is nothing to change. */
  const getAction = ({ text, original }: { text: string; original: string }) => {
    const parsed = parse(text)
    // Leaving a field alone must not round its value to what is displayed.
    if (parsed === null || text === original) return null
    return () => onChange(Math.min(Math.max(parsed, min), max))
  }
  const finish = () => {
    if (!draft) return
    store.preview(null)
    getAction(draft)?.()
    setDraft(null)
  }

  const input = (
    <Input
      id={props.id}
      aria-label={props['aria-label']}
      disabled={props.disabled}
      inputMode="decimal"
      autoComplete="off"
      value={draft?.text ?? shown}
      placeholder={value === undefined ? m.editor_mixed() : undefined}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        const next = { text: event.target.value, original: draft?.original ?? shown }
        setDraft(next)
        store.preview(getAction(next))
      }}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          finish()
        } else if (event.key === 'Escape' && draft !== null) {
          event.stopPropagation()
          store.preview(null)
          setDraft(null)
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const current = draft === null ? value : (parse(draft.text) ?? value)
          if (current === undefined) return
          const change = (event.key === 'ArrowUp' ? step : -step) * (event.shiftKey ? 10 : 1)
          onChange(Math.min(Math.max(roundMm(current + change), min), max))
          setDraft(null)
        }
      }}
      className={cn(
        'shadow-none max-lg:h-11',
        props.suggestions && 'pr-9 max-lg:pr-11',
        props.className,
      )}
    />
  )
  if (!props.suggestions) return input
  return (
    <div className="relative">
      {input}
      <SuggestionList {...props} suggestions={props.suggestions} />
    </div>
  )
}

function SuggestionList(props: NumberInputProps & { suggestions: readonly number[] }) {
  const { value: current, format, onChange, min = -Infinity, max = Infinity } = props
  const { store } = useEditorContext()
  const id = useId()
  // By their text, because some look alike in inches. The current value is one of them, so that the
  // list opens at it.
  const values = new Map(
    [...props.suggestions.filter((value) => value >= min && value <= max), current]
      .filter((value) => value !== undefined)
      .map((value) => [format(value), value]),
  )
  const items = [...values]
    .toSorted(([, a], [, b]) => a - b)
    .map(([label, value]) => ({ label, value: String(value) }))
  const choose = (value: string) => {
    if (Number(value) !== current) onChange(Number(value))
  }
  return (
    <Select<string>
      items={items}
      value={current === undefined ? null : String(current)}
      onValueChange={(value) => {
        if (value !== null) choose(value)
      }}
      disabled={props.disabled}
      {...getListPreview(store, choose)}
    >
      <SelectTrigger
        id={id}
        aria-label={m.editor_choose_value()}
        aria-labelledby={props.id && `${getCaptionId(props.id)} ${id}`}
        className="absolute inset-y-0 right-0 h-full! w-9 justify-center border-transparent bg-transparent p-0 shadow-none max-lg:w-11 dark:bg-transparent"
      />
      <SelectContent alignItemWithTrigger={false} align="end" className="max-h-72 min-w-28">
        {items.map(({ value, label }) => (
          <SelectItem key={value} value={value} className="max-lg:min-h-11">
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function parseNumber(text: string): number | null {
  const match = /^\s*(-?\d*[.,]?\d+)\s*(?:pt|°|%|em)?\s*$/i.exec(text)
  return match?.[1] ? Number(match[1].replace(',', '.')) : null
}

/** Suggestions in millimetres. */
export const LINE_WIDTHS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.8, 1, 1.5, 2, 3, 5]
export const CORNER_RADII = [0, 0.5, 1, 1.5, 2, 3, 4, 5, 8, 10]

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

/** The displayed precision of inches, so that suggestions are what their text says. */
const HUNDREDTH_INCH = MM_PER_INCH / 100
const toHundredthInch = (mm: number) => roundMm(Math.round(mm / HUNDREDTH_INCH) * HUNDREDTH_INCH)

/** Millimetres, also the suggestions; shown and typed in the unit the user prefers. */
export function LengthInput(props: Omit<NumberInputProps, 'format' | 'parse' | 'step'>) {
  const { units } = useSettings().settings
  return (
    <NumberInput
      {...props}
      step={units === 'mm' ? 0.1 : 0.254}
      suggestions={units === 'mm' ? props.suggestions : props.suggestions?.map(toHundredthInch)}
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
  disabled?: boolean
  className?: string
}

/** For `Select`: shows on the canvas what choosing the option pointed at, or moved to by keys, does. */
function getListPreview<Value extends string>(
  store: EditorStore,
  onChange: (value: Value) => void,
): Pick<ComponentProps<typeof Select<Value>>, 'onItemHighlighted' | 'onOpenChange'> {
  return {
    // `none`: the list has just been opened or closed, nobody has pointed at anything.
    onItemHighlighted: (value, { reason }) =>
      store.preview(value === undefined || reason === 'none' ? null : () => onChange(value)),
    onOpenChange: (isOpen) => {
      if (!isOpen) store.preview(null)
    },
  }
}

export function Choice<Value extends string>(props: ChoiceProps<Value>) {
  const { options, onChange } = props
  const { store } = useEditorContext()
  return (
    <Select
      items={options}
      value={props.value ?? null}
      onValueChange={(value) => {
        if (value !== null) onChange(value)
      }}
      disabled={props.disabled}
      {...getListPreview(store, onChange)}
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
  const { store } = useEditorContext()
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
          {...getHoverPreview(store, props.disabled ? undefined : () => onChange(value))}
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
  /** Default true. False if it is not about how the label looks. */
  hasPreview?: boolean
}) {
  const { hasPreview = true, onChange } = props
  const { store } = useEditorContext()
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
        onCheckedChange={onChange}
        {...getHoverPreview(store, hasPreview ? () => onChange(!props.checked) : undefined)}
      />
    </div>
  )
}
