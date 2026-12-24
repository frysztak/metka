import { useQuery } from '@tanstack/react-query'
import { ChevronDownIcon, RulerDimensionLineIcon } from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  createBorder,
  createLabelDefinition,
  getCanvasSize,
  type LabelBorder,
  type LabelDefinition,
  labelSizePresets,
  LIMITS,
  type MediaType,
  mediaTypes,
  RANGES,
  setBorder,
  setLabel,
} from '@/lib/label'
import { getMediaTypeName, getSizeName } from '@/lib/label/names'
import { trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { getHoverPreview, useDocument, useEditor, useEditorContext } from '../context'
import {
  ChoiceField,
  CORNER_RADII,
  Field,
  Group,
  LengthInput,
  LINE_WIDTHS,
  Segments,
  SwitchField,
} from '../fields'
import { getDocument } from '../model/store'

const isSameMedia = (a: LabelDefinition, b: LabelDefinition) =>
  a.shape === b.shape && a.height === b.height && (a.shape === 'tape' || a.width === b.width)

/** Presets come with an orientation, but the one the user has chosen is kept if it makes sense. */
function keepOrientation(current: LabelDefinition, next: LabelDefinition): LabelDefinition {
  const isAlike =
    current.shape === next.shape && current.width >= current.height === next.width >= next.height
  return isAlike ? { ...next, orientation: current.orientation } : next
}

export function SizeField() {
  const { store, openDialog } = useEditorContext()
  const { units } = useSettings().settings
  const { label } = useDocument()
  const savedSizes = useQuery(trpc.sizes.list.queryOptions()).data ?? []
  const id = useId()

  const saved = savedSizes.map((size) => ({
    id: size.id,
    name: size.name,
    label: size.label,
  }))
  const presets = labelSizePresets.map((preset) => ({
    id: preset.id,
    name: null,
    label: createLabelDefinition(preset),
    featured: preset.featured,
  }))
  const current = [...saved, ...presets].find((size) => isSameMedia(size.label, label))

  const choose = (value: string) => {
    const size = [...saved, ...presets].find((candidate) => candidate.id === value)
    if (size) store.resizeLabel(keepOrientation(label, size.label))
  }
  const renderItems = (
    sizes: readonly { id: string; name: string | null; label: LabelDefinition }[],
  ) =>
    sizes.map((size) => (
      <DropdownMenuRadioItem
        key={size.id}
        value={size.id}
        closeOnClick
        className="max-lg:min-h-11"
        {...getHoverPreview(store, () => choose(size.id))}
      >
        {size.name ?? getSizeName(size.label, units)}
        {size.name && (
          <span className="text-muted-foreground">{getSizeName(size.label, units)}</span>
        )}
      </DropdownMenuRadioItem>
    ))

  return (
    <Field label={m.editor_size()} htmlFor={id}>
      <DropdownMenu onOpenChange={(isOpen) => !isOpen && store.preview(null)}>
        <DropdownMenuTrigger
          render={
            <Button
              id={id}
              variant="outline"
              className="justify-between px-3 font-normal shadow-none max-lg:h-11"
            >
              {getSizeName(label, units)}
              <ChevronDownIcon className="text-muted-foreground" />
            </Button>
          }
        />
        <DropdownMenuContent className="max-h-[min(420px,var(--available-height))] min-w-60">
          <DropdownMenuItem className="max-lg:min-h-11" onClick={() => openDialog('size')}>
            <RulerDimensionLineIcon />
            {m.editor_custom_size()}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={current?.id ?? ''} onValueChange={choose}>
            {saved.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{m.editor_saved_sizes()}</DropdownMenuLabel>
                {renderItems(saved)}
              </DropdownMenuGroup>
            )}
            <DropdownMenuGroup>
              <DropdownMenuLabel>{m.editor_common_sizes()}</DropdownMenuLabel>
              {renderItems(presets.filter((preset) => preset.featured))}
            </DropdownMenuGroup>
            <DropdownMenuGroup>
              <DropdownMenuLabel>{m.editor_more_sizes()}</DropdownMenuLabel>
              {renderItems(presets.filter((preset) => !preset.featured))}
            </DropdownMenuGroup>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Field>
  )
}

export function OrientationField() {
  const { store } = useEditorContext()
  const { label } = useDocument()
  const { width, height } = getCanvasSize(label)
  if (label.shape === 'round' || width === height) return null
  return (
    <Segments
      aria-label={m.editor_orientation()}
      value={label.orientation}
      options={[
        { value: 'landscape', label: m.editor_landscape() },
        { value: 'portrait', label: m.editor_portrait() },
      ]}
      onChange={(orientation) => store.resizeLabel({ orientation })}
    />
  )
}

/** Right after changing the size: whether the content was scaled with it. */
export function ContentScalingField() {
  const { store } = useEditorContext()
  const scaled = useEditor((state) => {
    const { resize } = state
    const isRecent = resize !== null && resize.result === getDocument(state)
    return isRecent && resize.base.elements.length > 0 ? resize.scaled : null
  })
  if (scaled === null) return null
  return (
    <Group label={m.editor_content_scaling()}>
      <Segments
        aria-label={m.editor_content_scaling()}
        value={scaled ? 'scaled' : 'kept'}
        options={[
          { value: 'scaled', label: m.editor_content_scaled() },
          { value: 'kept', label: m.editor_content_kept() },
        ]}
        onChange={(value) => store.setContentScaled(value === 'scaled')}
      />
    </Group>
  )
}

function BorderFields() {
  const { store } = useEditorContext()
  const { label, border } = useDocument()
  const ids = { offset: useId(), thickness: useId() }
  const change = (next: LabelBorder | null) => store.edit((document) => setBorder(document, next))
  const halfSide = Math.min(label.width, label.height) / 2
  const [minThickness, maxThickness] = RANGES.borderThickness
  return (
    <>
      <SwitchField
        label={m.editor_border()}
        checked={border !== null}
        onChange={(checked) => change(checked ? createBorder(label) : null)}
      />
      {border && (
        <div className="grid grid-cols-2 gap-2.5">
          <Field label={m.editor_border_offset()} htmlFor={ids.offset}>
            <LengthInput
              id={ids.offset}
              value={border.offset}
              min={0}
              max={Math.min(RANGES.borderOffset[1], Math.max(0, halfSide - border.thickness))}
              suggestions={[0, 0.5, 1, 1.5, 2, 3, 4, 5]}
              onChange={(offset) => change({ ...border, offset })}
            />
          </Field>
          <Field label={m.editor_border_thickness()} htmlFor={ids.thickness}>
            <LengthInput
              id={ids.thickness}
              value={border.thickness}
              min={minThickness}
              max={Math.min(maxThickness, Math.max(minThickness, halfSide - border.offset))}
              suggestions={LINE_WIDTHS}
              onChange={(thickness) => change({ ...border, thickness })}
            />
          </Field>
        </div>
      )}
    </>
  )
}

/** Properties of the label itself, shown while nothing is selected. */
export function LabelProperties() {
  const { store } = useEditorContext()
  const { label } = useDocument()
  const ids = { margin: useId(), radius: useId(), length: useId() }
  const change = (changes: Partial<LabelDefinition>) =>
    store.edit((document) => setLabel(document, changes))
  const shortSide = Math.min(label.width, label.height)
  return (
    <>
      {label.shape === 'tape' && (
        <>
          <SwitchField
            label={m.editor_auto_length()}
            description={m.editor_auto_length_hint()}
            checked={label.autoLength}
            onChange={(autoLength) => change({ autoLength })}
          />
          {!label.autoLength && (
            <Field label={m.editor_length()} htmlFor={ids.length}>
              <LengthInput
                id={ids.length}
                value={label.width}
                min={LIMITS.labelMinMm}
                max={LIMITS.labelMaxMm}
                onChange={(width) => change({ width })}
              />
            </Field>
          )}
        </>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={m.editor_safe_margin()} htmlFor={ids.margin}>
          <LengthInput
            id={ids.margin}
            value={label.safeMargin}
            min={0}
            max={Math.min(50, shortSide / 2)}
            suggestions={[0, 0.5, 1, 1.5, 2, 3, 4, 5]}
            onChange={(safeMargin) => change({ safeMargin })}
          />
        </Field>
        {label.shape !== 'round' && (
          <Field label={m.editor_corner_radius()} htmlFor={ids.radius}>
            <LengthInput
              id={ids.radius}
              value={label.cornerRadius}
              min={0}
              max={Math.min(50, shortSide / 2)}
              suggestions={CORNER_RADII}
              onChange={(cornerRadius) => change({ cornerRadius })}
            />
          </Field>
        )}
      </div>
      <BorderFields />
      <ChoiceField<MediaType>
        label={m.editor_media_type()}
        value={label.mediaType}
        options={mediaTypes.map((value) => ({ value, label: getMediaTypeName(value) }))}
        onChange={(mediaType) => change({ mediaType })}
      />
    </>
  )
}
