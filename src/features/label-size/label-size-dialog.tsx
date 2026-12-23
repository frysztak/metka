import { useMutation, useQuery } from '@tanstack/react-query'
import { PrinterIcon } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { DialogCloseButton } from '@/components/layout/close-button'
import { createRunOnce } from '@/components/layout/run-once'
import { showMutationError, useIsOffline } from '@/components/layout/server-connection'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  createLabelDefinition,
  formatDimensions,
  formatNumber,
  type LabelDefinition,
  type LabelShape,
  labelShapes,
  labelSizePresets,
  mediaTypes,
  toDisplayUnit,
  type UnitSystem,
} from '@/lib/label'
import { getMediaTypeName, getShapeName } from '@/lib/label/names'
import { queryClient, trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { LabelOutline } from './label-outline'
import { usePrinterRoll, withShape } from './printer-roll'
import {
  formatMarginLimits,
  formatSideLimits,
  getDraftErrors,
  isSameSize,
  type LengthError,
  type LengthValue,
  parseLengthValue,
  type SizeDraft,
  toDraft,
  toLabelDefinition,
} from './size-form'

export interface LabelSizeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'create' starts a new label, 'edit' changes the size of an open one. */
  mode: 'create' | 'edit'
  /** Starting values; defaults to the first featured preset. */
  initial?: LabelDefinition
  onSubmit: (label: LabelDefinition) => void
}

/** Custom label size: shape, width, height, roll type and safe margin. */
export function LabelSizeDialog(props: LabelSizeDialogProps) {
  const { open, onOpenChange, mode, initial, onSubmit } = props
  const { settings } = useSettings()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-150"
      >
        <header className="flex flex-col gap-1 pt-5 pr-14 pl-6">
          <DialogTitle className="text-lg leading-snug font-semibold">
            {mode === 'create' ? m.size_create_title() : m.size_edit_title()}
          </DialogTitle>
          <DialogDescription>{m.size_intro()}</DialogDescription>
        </header>
        {/* The text of the fields depends on the units. */}
        <SizeForm
          key={settings.units}
          mode={mode}
          initial={initial}
          units={settings.units}
          onSubmit={(label) => {
            onOpenChange(false)
            onSubmit(label)
          }}
        />
        <DialogCloseButton />
      </DialogContent>
    </Dialog>
  )
}

const DEFAULT_SIZES: Record<LabelShape, Parameters<typeof createLabelDefinition>[0]> = {
  rect: { shape: 'rect', width: 50, height: 30 },
  round: { shape: 'round', width: 40, height: 40 },
  tape: { shape: 'tape', width: 40, height: 12 },
}

interface SizeFormProps {
  mode: LabelSizeDialogProps['mode']
  initial: LabelDefinition | undefined
  units: UnitSystem
  onSubmit: (label: LabelDefinition) => void
}

function SizeForm({ mode, initial, units, onSubmit }: SizeFormProps) {
  const locale = getLocale()
  const [shape, setShape] = useState<LabelShape>(initial?.shape ?? 'rect')
  // One per shape, so that looking at another shape does not lose what was typed.
  const [drafts, setDrafts] = useState<Record<LabelShape, SizeDraft>>(() => {
    const create = (key: LabelShape) =>
      toDraft(
        initial?.shape === key ? initial : createLabelDefinition(DEFAULT_SIZES[key]),
        units,
        locale,
      )
    return { rect: create('rect'), round: create('round'), tape: create('tape') }
  })
  const [shouldSave, setShouldSave] = useState(false)
  const saveSize = useSaveSize()
  const isOffline = useIsOffline()
  const { printer, roll } = usePrinterRoll()
  const id = useId()

  const draft = drafts[shape]
  const errors = getDraftErrors(shape, draft)
  const label = toLabelDefinition(shape, draft, initial)
  const change = (changes: Partial<SizeDraft>) =>
    setDrafts((all) => ({ ...all, [shape]: { ...all[shape], ...changes } }))
  const lengthProps = (name: 'width' | 'height' | 'safeMargin') => ({
    value: draft[name],
    error: getErrorMessage(
      errors[name],
      name === 'safeMargin'
        ? formatMarginLimits(shape, draft, units, locale)
        : formatSideLimits(units, locale),
    ),
    units,
    onChange: (value: LengthValue) => change({ [name]: value }),
  })

  const readFromPrinter = () => {
    if (!roll) return
    const size = withShape(roll, shape)
    setShape(size.shape)
    setDrafts((all) => ({
      ...all,
      [size.shape]: toDraft(createLabelDefinition(size), units, locale),
    }))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    // The dialog may be open inside another form of the page.
    event.stopPropagation()
    if (!label) return
    if (shouldSave) saveSize(label)
    onSubmit(label)
  }

  const readHint = printer
    ? roll
      ? roll.isShapeCertain
        ? undefined
        : m.size_read_no_shape({ printer: printer.name })
      : m.size_read_no_roll({ printer: printer.name })
    : m.size_read_no_printer()

  return (
    <form
      onSubmit={submit}
      noValidate
      className="pointer-coarse:[&_:is(button,[role=radio],[data-slot=input-group])]:min-h-11"
    >
      <div className="flex flex-col gap-6 px-6 py-5 sm:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{m.size_shape()}</span>
            <SegmentedControl
              aria-label={m.size_shape()}
              value={shape}
              onValueChange={setShape}
              options={labelShapes.map((value) => ({ value, label: getShapeName(value) }))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-2 items-start gap-2.5">
              {shape === 'round' ? (
                <LengthField label={m.size_diameter()} {...lengthProps('width')} />
              ) : shape === 'tape' ? (
                <>
                  <LengthField
                    label={m.size_length()}
                    placeholder={m.size_auto()}
                    describedBy={`${id}-auto`}
                    {...lengthProps('width')}
                  />
                  <LengthField label={m.size_tape_width()} {...lengthProps('height')} />
                </>
              ) : (
                <>
                  <LengthField label={m.size_width()} {...lengthProps('width')} />
                  <LengthField label={m.size_height()} {...lengthProps('height')} />
                </>
              )}
            </div>
            {shape === 'tape' && (
              <p id={`${id}-auto`} className="text-xs text-muted-foreground">
                {m.size_auto_hint()}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{m.size_roll_type()}</span>
            <Select
              items={mediaTypes.map((value) => ({ value, label: getMediaTypeName(value) }))}
              value={draft.mediaType}
              onValueChange={(mediaType) => mediaType && change({ mediaType })}
            >
              <SelectTrigger className="w-full" aria-label={m.size_roll_type()}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {mediaTypes.map((value) => (
                  <SelectItem key={value} value={value} className="pointer-coarse:min-h-11">
                    {getMediaTypeName(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <LengthField label={m.size_safe_margin()} {...lengthProps('safeMargin')} />
          <div className="flex flex-col items-start gap-1.5">
            <Button
              type="button"
              variant="outline"
              className="h-8.5 border-dashed border-border-strong px-3 text-[13px] font-normal shadow-none"
              disabled={!roll}
              aria-describedby={readHint ? `${id}-read` : undefined}
              onClick={readFromPrinter}
            >
              <PrinterIcon strokeWidth={1.75} />
              {m.size_read()}
            </Button>
            {readHint && (
              <p id={`${id}-read`} className="text-xs text-muted-foreground">
                {readHint}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border bg-muted/50 p-4 max-sm:gap-2 max-sm:p-3 max-sm:order-first sm:w-50">
          <div className="flex h-16 items-center justify-center sm:h-auto">
            {label && (
              <>
                <LabelOutline
                  label={label}
                  maxWidth={150}
                  maxHeight={150}
                  className="max-sm:hidden"
                />
                <LabelOutline label={label} maxWidth={200} maxHeight={60} className="sm:hidden" />
              </>
            )}
          </div>
          <span className="font-mono text-xs text-muted-foreground" aria-live="polite">
            {label ? describeSize(label, units, locale) : '–'}
          </span>
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t px-6 py-4">
        <label
          className={cn(
            'mr-auto flex items-center max-sm:w-full gap-2 py-1 pointer-coarse:min-h-11 text-[13px]',
            isOffline && 'opacity-50',
          )}
        >
          <Checkbox
            checked={shouldSave}
            onCheckedChange={(checked) => setShouldSave(checked)}
            disabled={isOffline}
          />
          {m.size_save()}
        </label>
        <DialogClose render={<Button variant="outline" className="h-9.5 px-4 shadow-none" />}>
          {m.shell_cancel()}
        </DialogClose>
        <Button
          type="submit"
          className="h-9.5 px-4"
          disabled={!label || (mode === 'create' && isOffline)}
        >
          {mode === 'create' ? m.size_create() : m.size_apply()}
        </Button>
      </footer>
    </form>
  )
}

/** `62 × 29 mm`, `⌀ 40 mm`, `auto × 12 mm`. */
function describeSize(label: LabelDefinition, units: UnitSystem, locale: string): string {
  if (label.shape !== 'tape') return formatDimensions(label, units, locale)
  const length = label.autoLength
    ? m.size_auto().toLowerCase()
    : formatNumber(toDisplayUnit(label.width, units), locale)
  return `${length} × ${formatDimensions(label, units, locale)}`
}

interface LengthFieldProps {
  label: string
  value: LengthValue
  /** What is wrong with the value, if anything. */
  error: string | undefined
  units: UnitSystem
  placeholder?: string
  describedBy?: string
  onChange: (value: LengthValue) => void
}

function LengthField(props: LengthFieldProps) {
  const { label, value, error, units, placeholder, describedBy, onChange } = props
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <InputGroup className="shadow-none">
        <InputGroupInput
          id={id}
          value={value.text}
          placeholder={placeholder}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={error !== undefined}
          aria-describedby={error ? `${id}-error` : describedBy}
          onChange={(event) => onChange(parseLengthValue(event.target.value, units))}
          onFocus={(event) => event.target.select()}
        />
        <InputGroupAddon align="inline-end" className="pr-3 text-[13px] font-normal">
          {units}
        </InputGroupAddon>
      </InputGroup>
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function getErrorMessage(error: LengthError | undefined, limits: { min: string; max: string }) {
  if (!error) return undefined
  return error === 'number' ? m.size_error_number(limits) : m.size_error_range(limits)
}

const saveOnce = createRunOnce()

/** Adds a size to the ones on Home, unless it is there already. */
function useSaveSize() {
  const sizes = useQuery(trpc.sizes.list.queryOptions())
  const create = useMutation(
    trpc.sizes.create.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.sizes.pathFilter()),
      onError: showMutationError,
    }),
  )
  return (label: LabelDefinition) => {
    const known = [
      ...labelSizePresets.filter((preset) => preset.featured).map(createLabelDefinition),
      ...(sizes.data?.map((size) => size.label) ?? []),
    ]
    if (known.some((other) => isSameSize(other, label))) return
    void saveOnce(() => create.mutateAsync({ label }))
  }
}
