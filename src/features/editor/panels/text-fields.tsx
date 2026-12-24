import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignVerticalJustifyCenterIcon,
  AlignVerticalJustifyEndIcon,
  AlignVerticalJustifyStartIcon,
  MinusIcon,
  PlusIcon,
} from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  type ElementPatch,
  type FontId,
  type FontWeight,
  fontWeights,
  formatNumber,
  LIMITS,
  type TextElement,
  type TextFit,
  type TextLikeElement,
} from '@/lib/label'
import { getFontWeightName } from '@/lib/label/names'
import { fontCatalogue, getFont } from '@/lib/label/render'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { patchText, previewText } from '../commands'
import { useEditorContext } from '../context'
import {
  Choice,
  ChoiceField,
  Field,
  getPreviewProps,
  Group,
  PlainNumberInput,
  Segments,
} from '../fields'
import { getShared } from '../model/shared'

interface TextProps {
  elements: readonly TextLikeElement[]
}

function useTextPatch(elements: readonly TextLikeElement[]) {
  const { store } = useEditorContext()
  const ids = elements.map((element) => element.id)
  return (patch: ElementPatch, options?: { join?: boolean }) =>
    patchText(store, ids, patch, options)
}

const MIN_SIZE = 1
const MAX_SIZE = 500
/** Points. Any other size can be typed. */
const COMMON_SIZES = [
  6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 60, 72, 96, 144,
]

export function ContentField({ element }: { element: TextElement }) {
  const { store } = useEditorContext()
  const id = useId()
  return (
    <Field label={m.editor_text_content()} htmlFor={id}>
      <Textarea
        id={id}
        data-primary-field=""
        value={element.content}
        maxLength={LIMITS.textLength}
        rows={2}
        onChange={(event) =>
          patchText(store, [element.id], { content: event.target.value }, { join: true })
        }
        onBlur={() => store.seal()}
        className="max-h-60 min-h-14.5 resize-none px-3 shadow-none"
      />
    </Field>
  )
}

const getFontOptions = () =>
  fontCatalogue.map(({ id, name, family }) => ({
    value: id,
    label: name,
    render: <span style={{ fontFamily: `"${family}"` }}>{name}</span>,
  }))

const getWeightOptions = () =>
  fontWeights.map((weight) => ({
    value: String(weight),
    label: getFontWeightName(weight),
    render: <span style={{ fontWeight: weight }}>{getFontWeightName(weight)}</span>,
  }))

/** Whether the weight makes a difference for any of the elements. */
const haveWeights = (elements: readonly TextLikeElement[]) =>
  elements.some((element) => getFont(element.fontFamily).hasWeights)

const toWeight = (value: string): FontWeight =>
  fontWeights.find((weight) => String(weight) === value) ?? 400

/** A number to type, with a list of common ones that are shown on the canvas when pointed at. */
function FontSizeInput({ id, elements }: TextProps & { id: string }) {
  const { store } = useEditorContext()
  const patch = useTextPatch(elements)
  const ids = elements.map((element) => element.id)
  const fontSize = getShared(elements, 'fontSize')
  // The current size is in the list as well, so that the list opens at it.
  const sizes = [...new Set([...COMMON_SIZES, ...(fontSize === undefined ? [] : [fontSize])])]
    .toSorted((a, b) => a - b)
    .map((size) => ({ value: String(size), label: `${formatNumber(size, getLocale())} pt` }))
  return (
    <div className="relative">
      <PlainNumberInput
        id={id}
        suffix=" pt"
        value={fontSize}
        min={MIN_SIZE}
        max={MAX_SIZE}
        onChange={(size) => patch({ fontSize: Math.round(size * 10) / 10 })}
        className="pr-9 max-lg:pr-11"
      />
      <Select<string>
        items={sizes}
        value={fontSize === undefined ? null : String(fontSize)}
        onValueChange={(size) => {
          if (size !== null) patch({ fontSize: Number(size) })
        }}
        {...getPreviewProps<string>((size) =>
          previewText(store, ids, size === null ? null : { fontSize: Number(size) }),
        )}
      >
        <SelectTrigger
          aria-label={m.editor_font_size_choose()}
          className="absolute inset-y-0 right-0 h-full! w-9 justify-center border-transparent bg-transparent p-0 shadow-none max-lg:w-11 dark:bg-transparent"
        />
        <SelectContent alignItemWithTrigger={false} align="end" className="max-h-72 min-w-28">
          {sizes.map(({ value, label }) => (
            <SelectItem key={value} value={value} className="max-lg:min-h-11">
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function FontFields({ elements }: TextProps) {
  const { store } = useEditorContext()
  const patch = useTextPatch(elements)
  const ids = elements.map((element) => element.id)
  const sizeId = useId()
  const weight = getShared(elements, 'fontWeight')
  return (
    <>
      <ChoiceField<FontId>
        label={m.editor_font()}
        value={getShared(elements, 'fontFamily')}
        options={getFontOptions()}
        onChange={(fontFamily) => patch({ fontFamily })}
        onPreview={(fontFamily) => previewText(store, ids, fontFamily && { fontFamily })}
      />
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={m.editor_font_size()} htmlFor={sizeId}>
          <FontSizeInput id={sizeId} elements={elements} />
        </Field>
        <ChoiceField
          label={m.editor_font_weight()}
          value={weight === undefined ? undefined : String(weight)}
          options={getWeightOptions()}
          disabled={!haveWeights(elements)}
          onChange={(value) => patch({ fontWeight: toWeight(value) })}
          onPreview={(value) =>
            previewText(store, ids, value === null ? null : { fontWeight: toWeight(value) })
          }
        />
      </div>
    </>
  )
}

export function AlignmentSegments({ elements }: TextProps) {
  const patch = useTextPatch(elements)
  return (
    <Segments
      aria-label={m.editor_text_alignment()}
      value={getShared(elements, 'align')}
      options={[
        { value: 'left', label: m.editor_align_left(), icon: AlignLeftIcon },
        { value: 'center', label: m.editor_align_center(), icon: AlignCenterIcon },
        { value: 'right', label: m.editor_align_right(), icon: AlignRightIcon },
      ]}
      onChange={(align) => patch({ align })}
    />
  )
}

/** How the text behaves in its box, and spacing. */
export function TextBoxFields({ elements }: TextProps) {
  const patch = useTextPatch(elements)
  const ids = { lineHeight: useId(), spacing: useId() }
  const fit = getShared(elements, 'fit')
  return (
    <>
      <ChoiceField<TextFit>
        label={m.editor_text_fit()}
        value={fit}
        options={[
          { value: 'hug', label: m.editor_text_fit_hug() },
          { value: 'wrap', label: m.editor_text_fit_wrap() },
          { value: 'shrink', label: m.editor_text_fit_shrink() },
        ]}
        onChange={(value) => patch({ fit: value })}
      />
      {fit !== 'hug' && (
        <Group label={m.editor_vertical_alignment()}>
          <Segments
            aria-label={m.editor_vertical_alignment()}
            value={getShared(elements, 'verticalAlign')}
            options={[
              { value: 'top', label: m.editor_align_top(), icon: AlignVerticalJustifyStartIcon },
              {
                value: 'middle',
                label: m.editor_align_middle(),
                icon: AlignVerticalJustifyCenterIcon,
              },
              {
                value: 'bottom',
                label: m.editor_align_bottom(),
                icon: AlignVerticalJustifyEndIcon,
              },
            ]}
            onChange={(verticalAlign) => patch({ verticalAlign })}
          />
        </Group>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={m.editor_line_height()} htmlFor={ids.lineHeight}>
          <PlainNumberInput
            id={ids.lineHeight}
            value={getShared(elements, 'lineHeight')}
            min={0.5}
            max={4}
            step={0.05}
            onChange={(lineHeight) => patch({ lineHeight })}
          />
        </Field>
        <Field label={m.editor_letter_spacing()} htmlFor={ids.spacing}>
          <PlainNumberInput
            id={ids.spacing}
            suffix="%"
            value={toPercent(getShared(elements, 'letterSpacing'))}
            min={-20}
            max={200}
            onChange={(percent) => patch({ letterSpacing: Math.round(percent * 10) / 1000 })}
          />
        </Field>
      </div>
    </>
  )
}

const toPercent = (em: number | undefined) =>
  em === undefined ? undefined : Math.round(em * 1000) / 10

/** The most used text properties in little space, for the sheet on phones. */
export function CompactTextFields({ elements }: TextProps) {
  const { store } = useEditorContext()
  const patch = useTextPatch(elements)
  const ids = elements.map((element) => element.id)
  const [first] = elements
  const fontSize = getShared(elements, 'fontSize')
  const family = getShared(elements, 'fontFamily')
  const weight = getShared(elements, 'fontWeight')
  const invert = getShared(elements, 'invert') ?? false
  const step = (direction: 1 | -1) => {
    if (fontSize === undefined) return
    const next = Math.round(fontSize) + direction
    patch({ fontSize: Math.min(Math.max(next, MIN_SIZE), MAX_SIZE) }, { join: true })
  }
  const isBold = weight === 700
  return (
    <>
      {elements.length === 1 && first?.type === 'text' && (
        <Textarea
          aria-label={m.editor_text_content()}
          data-primary-field=""
          value={first.content}
          maxLength={LIMITS.textLength}
          rows={1}
          onChange={(event) => patch({ content: event.target.value }, { join: true })}
          onBlur={() => store.seal()}
          className="max-h-32 min-h-11 resize-none rounded-lg px-3 py-2.5 shadow-none"
        />
      )}
      <div className="flex gap-2">
        <Choice<FontId>
          aria-label={m.editor_font()}
          value={family}
          options={getFontOptions().map((option) => ({
            ...option,
            label:
              option.value === family &&
              getFont(family).hasWeights &&
              weight !== undefined &&
              weight !== 400
                ? `${getFont(family).name} ${getFontWeightName(weight)}`
                : option.label,
          }))}
          onChange={(fontFamily) => patch({ fontFamily })}
          onPreview={(fontFamily) => previewText(store, ids, fontFamily && { fontFamily })}
          className="flex-1 rounded-lg px-3 text-[15px]"
        />
        <Button
          variant="outline"
          aria-label={m.font_weight_bold()}
          aria-pressed={isBold}
          disabled={!haveWeights(elements)}
          className="size-11 rounded-lg text-[15px] font-bold shadow-none aria-pressed:bg-primary dark:aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => patch({ fontWeight: isBold ? 400 : 700 })}
        >
          B
        </Button>
        <fieldset
          aria-label={m.editor_font_size()}
          className="flex h-11 items-center rounded-lg shadow-[inset_0_0_0_1px_var(--color-border)]"
        >
          <Button
            variant="ghost"
            aria-label={m.editor_smaller()}
            className="size-11"
            onClick={() => step(-1)}
          >
            <MinusIcon />
          </Button>
          <span className="w-8 text-center text-[15px] tabular-nums">{fontSize ?? '–'}</span>
          <Button
            variant="ghost"
            aria-label={m.editor_larger()}
            className="size-11"
            onClick={() => step(1)}
          >
            <PlusIcon />
          </Button>
        </fieldset>
      </div>
      <div className="flex gap-2">
        <AlignmentSegments elements={elements} />
        <Button
          variant="outline"
          aria-pressed={invert}
          className="h-11 rounded-lg px-3.5 shadow-none aria-pressed:bg-primary dark:aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => patch({ invert: !invert })}
        >
          {m.editor_invert_short()}
        </Button>
      </div>
    </>
  )
}

/** Fixed text around a date or number. */
export function AffixFields({ element }: { element: Exclude<TextLikeElement, TextElement> }) {
  const { store } = useEditorContext()
  const patch = useTextPatch([element])
  const ids = { prefix: useId(), suffix: useId() }
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <Field label={m.editor_prefix()} htmlFor={ids.prefix}>
        <Input
          id={ids.prefix}
          data-primary-field=""
          value={element.prefix}
          maxLength={LIMITS.nameLength}
          onChange={(event) => patch({ prefix: event.target.value }, { join: true })}
          onBlur={() => store.seal()}
          className="shadow-none max-lg:h-11"
        />
      </Field>
      <Field label={m.editor_suffix()} htmlFor={ids.suffix}>
        <Input
          id={ids.suffix}
          value={element.suffix}
          maxLength={LIMITS.nameLength}
          onChange={(event) => patch({ suffix: event.target.value }, { join: true })}
          onBlur={() => store.seal()}
          className="shadow-none max-lg:h-11"
        />
      </Field>
    </div>
  )
}
