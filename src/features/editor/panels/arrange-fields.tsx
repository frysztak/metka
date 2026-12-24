import {
  AlignCenterHorizontalIcon,
  AlignCenterVerticalIcon,
  AlignEndHorizontalIcon,
  AlignEndVerticalIcon,
  AlignHorizontalSpaceAroundIcon,
  AlignStartHorizontalIcon,
  AlignStartVerticalIcon,
  AlignVerticalSpaceAroundIcon,
  type LucideIcon,
} from 'lucide-react'
import { useId } from 'react'
import {
  getBounds,
  getElement,
  getUnionBounds,
  type LabelAlignment,
  labelAlignments,
  type LabelElement,
  MIN_ELEMENT_SIZE,
  moveElements,
  normalizeRotation,
  rotateElements,
} from '@/lib/label'
import { m } from '@/paraglide/messages'
import { alignSelected, distributeSelected, getVisibleRange, setVisibleRect } from '../commands'
import { useEditor, useEditorContext } from '../context'
import { getCaptionId, Group, IconButton, InsetLengthInput, PlainNumberInput } from '../fields'
import { getShared } from '../model/shared'
import { type EditorState, getShownDocument } from '../model/store'

/** The element as it is on the canvas right now, also while it is being dragged. */
const selectShown = (id: string) => (state: EditorState) => getElement(getShownDocument(state), id)

export function PositionFields({ id }: { id: string }) {
  const { store } = useEditorContext()
  const element = useEditor(selectShown(id))
  if (!element) return null
  const visible = getBounds(element)
  const change = (key: 'x' | 'y' | 'width' | 'height') => (value: number) =>
    setVisibleRect(store, id, { [key]: value })
  const minSize = element.type === 'line' ? 0.1 : MIN_ELEMENT_SIZE
  return (
    <Group label={m.editor_position()}>
      <div className="grid grid-cols-2 gap-2">
        <InsetLengthInput
          letter="X"
          aria-label={m.editor_position_x()}
          value={visible.x}
          {...getVisibleRange(element, 'x')}
          disabled={element.locked}
          onChange={change('x')}
        />
        <InsetLengthInput
          letter="Y"
          aria-label={m.editor_position_y()}
          value={visible.y}
          {...getVisibleRange(element, 'y')}
          disabled={element.locked}
          onChange={change('y')}
        />
        <InsetLengthInput
          letter={m.editor_width_letter()}
          aria-label={m.editor_width()}
          value={element.width}
          min={minSize}
          max={1000}
          disabled={element.locked}
          onChange={change('width')}
        />
        <InsetLengthInput
          letter={m.editor_height_letter()}
          aria-label={m.editor_height()}
          value={element.height}
          min={minSize}
          max={1000}
          disabled={element.locked}
          onChange={change('height')}
        />
      </div>
      {element.rotation !== 0 && (
        <p className="text-xs text-muted-foreground">{m.editor_position_rotated()}</p>
      )}
    </Group>
  )
}

/** Moves several elements together. */
export function GroupPositionFields({ elements }: { elements: readonly LabelElement[] }) {
  const { store } = useEditorContext()
  const bounds = getUnionBounds(elements)
  if (!bounds) return null
  const move = (dx: number, dy: number) =>
    store.edit((document) => moveElements(document, store.selection, dx, dy))
  return (
    <Group label={m.editor_position()}>
      <div className="grid grid-cols-2 gap-2">
        <InsetLengthInput
          letter="X"
          aria-label={m.editor_position_x()}
          value={bounds.x}
          onChange={(x) => move(x - bounds.x, 0)}
        />
        <InsetLengthInput
          letter="Y"
          aria-label={m.editor_position_y()}
          value={bounds.y}
          onChange={(y) => move(0, y - bounds.y)}
        />
      </div>
    </Group>
  )
}

const alignmentButtons: Record<LabelAlignment, { icon: LucideIcon; label: () => string }> = {
  left: { icon: AlignStartVerticalIcon, label: m.editor_align_edges_left },
  center: { icon: AlignCenterVerticalIcon, label: m.editor_align_centers_x },
  right: { icon: AlignEndVerticalIcon, label: m.editor_align_edges_right },
  top: { icon: AlignStartHorizontalIcon, label: m.editor_align_edges_top },
  middle: { icon: AlignCenterHorizontalIcon, label: m.editor_align_centers_y },
  bottom: { icon: AlignEndHorizontalIcon, label: m.editor_align_edges_bottom },
}
const arrangeButton = 'w-full rounded-sm shadow-none max-lg:h-11'

export function AlignFields({ target }: { target: 'label' | 'selection' }) {
  const { store } = useEditorContext()
  const title = target === 'label' ? m.editor_align_to_label() : m.editor_align_to_each_other()
  return (
    <Group label={title}>
      <fieldset aria-label={title} className="grid grid-cols-6 gap-1">
        {labelAlignments.map((alignment) => (
          <IconButton
            key={alignment}
            variant="outline"
            icon={alignmentButtons[alignment].icon}
            label={alignmentButtons[alignment].label()}
            className={arrangeButton}
            hasPreview
            onClick={() => alignSelected(store, alignment, target)}
          />
        ))}
      </fieldset>
    </Group>
  )
}

export function DistributeFields() {
  const { store } = useEditorContext()
  return (
    <Group label={m.editor_distribute()}>
      <fieldset aria-label={m.editor_distribute()} className="grid grid-cols-6 gap-1">
        <IconButton
          variant="outline"
          icon={AlignHorizontalSpaceAroundIcon}
          label={m.editor_distribute_x()}
          className={arrangeButton}
          hasPreview
          onClick={() => distributeSelected(store, 'x')}
        />
        <IconButton
          variant="outline"
          icon={AlignVerticalSpaceAroundIcon}
          label={m.editor_distribute_y()}
          className={arrangeButton}
          hasPreview
          onClick={() => distributeSelected(store, 'y')}
        />
      </fieldset>
    </Group>
  )
}

export function RotationField({ elements }: { elements: readonly LabelElement[] }) {
  const { store } = useEditorContext()
  const htmlId = useId()
  const [first] = elements
  const live = useEditor((state) =>
    first && elements.length === 1 ? getElement(getShownDocument(state), first.id) : undefined,
  )
  const ids = elements.map((element) => element.id)
  return (
    <div className="flex items-center justify-between gap-3">
      <label id={getCaptionId(htmlId)} htmlFor={htmlId} className="text-[13px] font-medium">
        {m.editor_rotation()}
      </label>
      <PlainNumberInput
        id={htmlId}
        suffix="°"
        value={live ? live.rotation : getShared(elements, 'rotation')}
        disabled={elements.every((element) => element.locked)}
        onChange={(degrees) =>
          store.edit((document) => rotateElements(document, ids, normalizeRotation(degrees)))
        }
        suggestions={[0, 45, 90, 135, 180, 225, 270, 315]}
        className="h-8 w-25 rounded-sm font-mono md:text-[13px]"
      />
    </div>
  )
}
