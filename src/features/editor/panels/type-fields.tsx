/** Properties that belong to one type of element. */
import { ImageUpIcon } from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Textarea } from '@/components/ui/textarea'
import {
  type BarcodeElement,
  type DateElement,
  dateFormats,
  type DateLocale,
  type ElementPatch,
  type ErrorCorrection,
  formatDate,
  getDateValue,
  getSerialValue,
  type IconElement,
  type ImageElement,
  type LabelElement,
  type LineElement,
  type QrElement,
  type SerialElement,
  type ShapeElement,
  symbologies,
  type Symbology,
} from '@/lib/label'
import { getIconPaths, ICON_GRID } from '@/lib/label/icons'
import { getIssueMessage, symbologyNames } from '@/lib/label/names'
import type { LabelIssue } from '@/lib/label/render'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { patchText, setRect } from '../commands'
import { useEditor, useEditorContext } from '../context'
import {
  ChoiceField,
  CORNER_RADII,
  Field,
  Group,
  LengthInput,
  LINE_WIDTHS,
  PlainNumberInput,
  Segments,
  SwitchField,
} from '../fields'
import { useIssues } from '../use-issues'
import { AffixFields } from './text-fields'

function usePatch(element: LabelElement) {
  const { store } = useEditorContext()
  return (patch: ElementPatch, options?: { join?: boolean }) =>
    store.patch([element.id], patch, options)
}

/** The fields of a type, without the ones shared by all text. */
export function TypeFields({ element }: { element: LabelElement }) {
  switch (element.type) {
    case 'text':
      return null
    case 'date':
      return <DateFields element={element} />
    case 'serial':
      return <SerialFields element={element} />
    case 'barcode':
      return <BarcodeFields element={element} />
    case 'qr':
      return <QrFields element={element} />
    case 'image':
      return <ImageFields element={element} />
    case 'shape':
      return <ShapeFields element={element} />
    case 'icon':
      return <IconFields element={element} />
    case 'line':
      return <LineFields element={element} />
  }
}

const isAboutValue = ({ code }: LabelIssue) =>
  code.startsWith('code-') &&
  code !== 'code-tilted' &&
  code !== 'code-too-small' &&
  code !== 'code-crowded'

/** The message about a wrong value, shown at the field rather than in the general list. */
function useValueIssue(id: string): string | null {
  const issue = useIssues().find(
    (candidate) => candidate.elementId === id && isAboutValue(candidate),
  )
  return issue ? getIssueMessage(issue.code) : null
}

/** Problems of an element that no field of its own explains. */
export function ElementIssues({ id }: { id: string }) {
  const issues = useIssues().filter((issue) => issue.elementId === id && !isAboutValue(issue))
  if (issues.length === 0) return null
  return (
    <ul className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-[13px]">
      {issues.map(({ code, severity }) => (
        <li
          key={code}
          className={
            severity === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'
          }
        >
          {getIssueMessage(code)}
        </li>
      ))}
    </ul>
  )
}

function FieldMessage({ id, text }: { id: string; text: string | null }) {
  return (
    <p id={id} aria-live="polite" className={cn('text-xs text-destructive', !text && 'hidden')}>
      {text}
    </p>
  )
}

function BarcodeFields({ element }: { element: BarcodeElement }) {
  const { store } = useEditorContext()
  const patch = usePatch(element)
  const issue = useValueIssue(element.id)
  const ids = { value: useId(), message: useId() }
  const hasCheckDigit = ['ean13', 'ean8', 'upca'].includes(element.symbology)
  return (
    <>
      <Field label={m.editor_code_value()} htmlFor={ids.value}>
        <Input
          id={ids.value}
          data-primary-field=""
          value={element.value}
          maxLength={200}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={issue !== null}
          aria-describedby={ids.message}
          onChange={(event) => patch({ value: event.target.value }, { join: true })}
          onBlur={() => store.seal()}
          className="font-mono shadow-none max-lg:h-11"
        />
        <FieldMessage id={ids.message} text={issue} />
        {hasCheckDigit && !issue && (
          <p className="text-xs text-muted-foreground">{m.editor_check_digit_hint()}</p>
        )}
      </Field>
      <ChoiceField<Symbology>
        label={m.editor_symbology()}
        value={element.symbology}
        options={symbologies.map((value) => ({ value, label: symbologyNames[value] }))}
        onChange={(symbology) => patch({ symbology })}
      />
      <SwitchField
        label={m.editor_show_text()}
        checked={element.showText}
        onChange={(showText) => patch({ showText })}
      />
    </>
  )
}

function QrFields({ element }: { element: QrElement }) {
  const { store } = useEditorContext()
  const patch = usePatch(element)
  const issue = useValueIssue(element.id)
  const ids = { value: useId(), message: useId() }
  return (
    <>
      <Field label={m.editor_qr_value()} htmlFor={ids.value}>
        <Textarea
          id={ids.value}
          data-primary-field=""
          value={element.value}
          maxLength={3000}
          rows={2}
          spellCheck={false}
          aria-invalid={issue !== null}
          aria-describedby={ids.message}
          onChange={(event) => patch({ value: event.target.value }, { join: true })}
          onBlur={() => store.seal()}
          className="max-h-40 min-h-14.5 resize-none px-3 break-all shadow-none"
        />
        <FieldMessage id={ids.message} text={issue} />
      </Field>
      <ChoiceField<ErrorCorrection>
        label={m.editor_error_correction()}
        value={element.errorCorrection}
        options={[
          { value: 'L', label: m.editor_error_correction_l() },
          { value: 'M', label: m.editor_error_correction_m() },
          { value: 'Q', label: m.editor_error_correction_q() },
          { value: 'H', label: m.editor_error_correction_h() },
        ]}
        onChange={(errorCorrection) => patch({ errorCorrection })}
      />
    </>
  )
}

function DateFields({ element }: { element: DateElement }) {
  const { store } = useEditorContext()
  const ids = { date: useId(), offset: useId() }
  const change = (patch: ElementPatch) => patchText(store, [element.id], patch)
  const value = getDateValue(element)
  return (
    <>
      <Group label={m.editor_date_source()}>
        <Segments
          aria-label={m.editor_date_source()}
          value={element.date === null ? 'printing' : 'fixed'}
          options={[
            { value: 'printing', label: m.editor_date_printing() },
            { value: 'fixed', label: m.editor_date_fixed() },
          ]}
          onChange={(source) =>
            change({
              date:
                source === 'printing'
                  ? null
                  : formatDate(getDateValue({ ...element, offsetDays: 0 }), 'yyyy-mm-dd', 'en'),
            })
          }
        />
      </Group>
      <div className="grid grid-cols-2 gap-2.5">
        {element.date !== null && (
          <Field label={m.element_date()} htmlFor={ids.date}>
            <Input
              id={ids.date}
              type="date"
              value={element.date}
              // Empty while the user is typing a part of it.
              onChange={(event) => event.target.value && change({ date: event.target.value })}
              className="shadow-none max-lg:h-11"
            />
          </Field>
        )}
        <Field label={m.editor_date_offset()} htmlFor={ids.offset}>
          <PlainNumberInput
            id={ids.offset}
            integer
            value={element.offsetDays}
            min={-36_500}
            max={36_500}
            suggestions={[0, 1, 2, 3, 5, 7, 14, 30, 60, 90, 180, 365]}
            onChange={(offsetDays) => change({ offsetDays })}
          />
        </Field>
      </div>
      <ChoiceField
        label={m.editor_date_format()}
        value={element.format}
        options={dateFormats.map((format) => ({
          value: format,
          label: formatDate(value, format, element.locale),
        }))}
        onChange={(format) => change({ format })}
      />
      <ChoiceField<DateLocale>
        label={m.editor_date_language()}
        value={element.locale}
        // Languages are listed under their own names.
        options={[
          { value: 'en', label: 'English' },
          { value: 'pl', label: 'Polski' },
        ]}
        onChange={(locale) => change({ locale })}
      />
      <AffixFields element={element} />
    </>
  )
}

function SerialFields({ element }: { element: SerialElement }) {
  const { store } = useEditorContext()
  const ids = { start: useId(), step: useId(), digits: useId() }
  const change = (patch: ElementPatch) => patchText(store, [element.id], patch)
  const examples = [0, 1, 2].map(
    (copy) => element.prefix + getSerialValue(element, copy) + element.suffix,
  )
  return (
    <>
      <div className="grid grid-cols-3 gap-2.5">
        <Field label={m.editor_serial_start()} htmlFor={ids.start}>
          <PlainNumberInput
            id={ids.start}
            integer
            value={element.start}
            min={0}
            max={999_999_999}
            onChange={(start) => change({ start })}
          />
        </Field>
        <Field label={m.editor_serial_step()} htmlFor={ids.step}>
          <PlainNumberInput
            id={ids.step}
            integer
            value={element.step}
            min={-10_000}
            max={10_000}
            onChange={(step) => change({ step })}
          />
        </Field>
        <Field label={m.editor_serial_digits()} htmlFor={ids.digits}>
          <PlainNumberInput
            id={ids.digits}
            integer
            value={element.digits}
            min={1}
            max={12}
            onChange={(digits) => change({ digits })}
          />
        </Field>
      </div>
      <AffixFields element={element} />
      <p className="text-xs break-words text-muted-foreground">
        {m.editor_serial_example({ examples: examples.join(', ') })}
      </p>
    </>
  )
}

function ImageFields({ element }: { element: ImageElement }) {
  const { store, pickImage } = useEditorContext()
  const isPreview = useEditor((state) => state.preview)
  const patch = usePatch(element)
  return (
    <>
      <Button
        variant="outline"
        data-primary-field=""
        className="shadow-none max-lg:h-11"
        onClick={() => pickImage(element.id)}
      >
        <ImageUpIcon strokeWidth={1.75} />
        {m.editor_image_replace()}
      </Button>
      <Group label={m.editor_image_mode()}>
        <Segments
          aria-label={m.editor_image_mode()}
          value={element.mode}
          options={[
            { value: 'dither', label: m.editor_image_dither() },
            { value: 'threshold', label: m.editor_image_threshold() },
          ]}
          onChange={(mode) => patch({ mode })}
        />
      </Group>
      <Group label={m.editor_image_darkness()}>
        <Slider
          aria-label={m.editor_image_darkness()}
          className="py-2 max-lg:py-0 max-lg:*:h-11"
          min={0}
          max={255}
          value={[element.threshold]}
          onValueChange={(value) => {
            const threshold = typeof value === 'number' ? value : value[0]
            if (threshold !== undefined) patch({ threshold }, { join: true })
          }}
          onValueCommitted={() => store.seal()}
        />
        {!isPreview && (
          <p className="text-xs text-muted-foreground">{m.editor_image_preview_hint()}</p>
        )}
      </Group>
      <Group label={m.editor_image_fit()}>
        <Segments
          aria-label={m.editor_image_fit()}
          value={element.fit}
          options={[
            { value: 'contain', label: m.editor_image_contain() },
            { value: 'cover', label: m.editor_image_cover() },
            { value: 'fill', label: m.editor_image_fill() },
          ]}
          onChange={(fit) => patch({ fit })}
        />
      </Group>
    </>
  )
}

function ShapeFields({ element }: { element: ShapeElement }) {
  const patch = usePatch(element)
  const ids = { stroke: useId(), radius: useId() }
  return (
    <>
      <Group label={m.element_shape()}>
        <Segments
          aria-label={m.element_shape()}
          value={element.shape}
          options={[
            { value: 'rect', label: m.label_shape_rect() },
            { value: 'ellipse', label: m.editor_ellipse() },
          ]}
          onChange={(shape) => patch({ shape })}
        />
      </Group>
      <Group label={m.editor_fill()}>
        <Segments
          aria-label={m.editor_fill()}
          value={element.fill}
          options={[
            { value: 'none', label: m.editor_fill_none() },
            { value: 'black', label: m.editor_fill_black() },
            { value: 'white', label: m.editor_fill_white() },
          ]}
          onChange={(fill) => patch({ fill })}
        />
      </Group>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={m.editor_outline_width()} htmlFor={ids.stroke}>
          <LengthInput
            id={ids.stroke}
            value={element.strokeWidth}
            min={0}
            max={50}
            suggestions={[0, ...LINE_WIDTHS]}
            onChange={(strokeWidth) => patch({ strokeWidth })}
          />
        </Field>
        {element.shape === 'rect' && (
          <Field label={m.editor_corner_radius()} htmlFor={ids.radius}>
            <LengthInput
              id={ids.radius}
              value={element.cornerRadius}
              min={0}
              max={250}
              suggestions={CORNER_RADII}
              onChange={(cornerRadius) => patch({ cornerRadius })}
            />
          </Field>
        )}
      </div>
    </>
  )
}

export function IconGraphic({ icon, className }: { icon: string; className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${ICON_GRID} ${ICON_GRID}`}
      aria-hidden="true"
      className={cn('fill-none stroke-current stroke-[1.75]', className)}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {getIconPaths(icon)?.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  )
}

function IconFields({ element }: { element: IconElement }) {
  const { pickIcon } = useEditorContext()
  const patch = usePatch(element)
  const id = useId()
  return (
    <div className="grid grid-cols-2 items-end gap-2.5">
      <Button
        variant="outline"
        data-primary-field=""
        className="shadow-none max-lg:h-11"
        onClick={() => pickIcon([element.id])}
      >
        <IconGraphic icon={element.icon} className="size-4.5" />
        {m.editor_icon_change()}
      </Button>
      <Field label={m.editor_icon_stroke()} htmlFor={id}>
        <PlainNumberInput
          id={id}
          value={element.strokeWidth}
          min={0.5}
          max={4}
          step={0.25}
          suggestions={[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4]}
          onChange={(strokeWidth) => patch({ strokeWidth })}
        />
      </Field>
    </div>
  )
}

function LineFields({ element }: { element: LineElement }) {
  const { store } = useEditorContext()
  const patch = usePatch(element)
  const id = useId()
  return (
    <>
      <ChoiceField<LineElement['style']>
        label={m.editor_line_style()}
        value={element.style}
        options={[
          { value: 'solid', label: m.editor_line_solid() },
          { value: 'dashed', label: m.editor_line_dashed() },
          { value: 'dotted', label: m.editor_line_dotted() },
        ]}
        onChange={(style) => patch({ style })}
      />
      <Field label={m.editor_line_thickness()} htmlFor={id}>
        <LengthInput
          id={id}
          value={element.height}
          min={0.1}
          max={50}
          suggestions={LINE_WIDTHS}
          // Around the middle, so that the line stays where it is.
          onChange={(height) =>
            setRect(store, element, { height, y: element.y + (element.height - height) / 2 })
          }
        />
      </Field>
    </>
  )
}
