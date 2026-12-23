import { type FormEvent, useId, useState } from 'react'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  formatLength,
  type LabelShape,
  labelShapes,
  LIMITS,
  type MediaType,
  mediaTypes,
  parseLength,
  type UnitSystem,
} from '@/lib/label'
import { getMediaTypeName, getShapeName } from '@/lib/label/names'
import type { DriverCapabilities } from '@/lib/printing'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { fitsPrinter, type Roll } from './rolls'
import { MediaTypeSelect } from './media-type-select'
import { touchTargets } from './touch'

interface CustomRollDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: Roll | null
  capabilities: DriverCapabilities | null
  onSubmit: (roll: Roll) => void
}

export function CustomRollDialog({ open, onOpenChange, ...props }: CustomRollDialogProps) {
  const { settings } = useSettings()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(touchTargets, 'sm:max-w-sm')} showCloseButton={false}>
        <CustomRollForm {...props} units={settings.units} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function CustomRollForm(
  props: Omit<CustomRollDialogProps, 'open' | 'onOpenChange'> & {
    units: UnitSystem
    onDone: () => void
  },
) {
  const { initial, capabilities, onSubmit, units, onDone } = props
  const id = useId()
  const format = (mm: number) => formatLength(mm, units, getLocale())
  const [shape, setShape] = useState<LabelShape>(initial?.shape ?? 'rect')
  const [width, setWidth] = useState(format(initial?.width ?? 50))
  const [height, setHeight] = useState(format(initial?.height ?? 30))
  const [mediaType, setMediaType] = useState<MediaType>(initial?.mediaType ?? 'gap')
  const [isChecked, setIsChecked] = useState(false)

  const parse = (text: string) => {
    const mm = parseLength(text, units)
    return mm !== null && mm >= LIMITS.labelMinMm && mm <= LIMITS.labelMaxMm ? mm : null
  }
  // A tape has no length of its own; the model wants one anyway.
  const widthMm = shape === 'tape' ? 40 : parse(width)
  const heightMm = shape === 'round' ? widthMm : parse(height)
  const roll: Roll | null =
    widthMm !== null && heightMm !== null
      ? { shape, width: widthMm, height: heightMm, mediaType }
      : null
  const rangeText = m.print_custom_range({
    min: format(LIMITS.labelMinMm),
    max: format(LIMITS.labelMaxMm),
  })
  const printerText =
    capabilities &&
    m.print_custom_printer_range({
      min: format(capabilities.mediaWidthMm.min),
      max: format(capabilities.mediaWidthMm.max),
    })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    // Dialogs are nested in React even though they are not in the DOM.
    event.stopPropagation()
    setIsChecked(true)
    if (!roll) return
    onSubmit(roll)
    onDone()
  }

  const widthInput = {
    id: `${id}-width`,
    label: shape === 'round' ? m.print_custom_diameter() : m.print_custom_width(),
    value: width,
    onChange: setWidth,
    isInvalid: isChecked && widthMm === null,
  }
  const heightInput = {
    id: `${id}-height`,
    label: shape === 'tape' ? m.print_custom_tape_width() : m.print_custom_height(),
    value: height,
    onChange: setHeight,
    isInvalid: isChecked && heightMm === null,
  }
  const inputs =
    shape === 'round' ? [widthInput] : shape === 'tape' ? [heightInput] : [widthInput, heightInput]

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="text-lg font-semibold">{m.print_custom_title()}</DialogTitle>
        <DialogDescription>{m.print_custom_body()}</DialogDescription>
      </DialogHeader>
      <SegmentedControl
        aria-label={m.print_custom_shape()}
        value={shape}
        onValueChange={(next) => {
          setShape(next)
          setMediaType(next === 'tape' ? 'continuous' : 'gap')
        }}
        options={labelShapes.map((value) => ({ value, label: getShapeName(value) }))}
      />
      <div className="grid grid-cols-2 gap-3">
        {inputs.map((input) => (
          <Field key={input.id} className="gap-1.5">
            <FieldLabel htmlFor={input.id}>{input.label}</FieldLabel>
            <Input
              id={input.id}
              value={input.value}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={input.isInvalid}
              onChange={(event) => input.onChange(event.target.value)}
            />
          </Field>
        ))}
      </div>
      <Field className="gap-1.5">
        <FieldLabel htmlFor={`${id}-media`}>{m.print_media_type()}</FieldLabel>
        <MediaTypeSelect
          id={`${id}-media`}
          value={mediaType}
          options={mediaTypes}
          onChange={setMediaType}
          getName={getMediaTypeName}
        />
      </Field>
      {isChecked && !roll && <FieldError>{rangeText}</FieldError>}
      {roll && !fitsPrinter(roll, capabilities) && (
        <p className="text-[13px] text-muted-foreground">{printerText}</p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{m.print_cancel()}</DialogClose>
        <Button type="submit">{m.print_custom_submit()}</Button>
      </DialogFooter>
    </form>
  )
}
