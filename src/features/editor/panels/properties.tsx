import { EllipsisIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import {
  getMovableUnits,
  getUnits,
  isTextLike,
  isWholeGroup,
  type LabelDocument,
  type LabelElement,
} from '@/lib/label'
import { getElementTypeName } from '@/lib/label/names'
import { m } from '@/paraglide/messages'
import { patchText } from '../commands'
import { useDocument, useEditorContext, useSelectedElements } from '../context'
import { ElementMenuItems } from '../element-menu'
import { Group, SwitchField } from '../fields'
import { getShared } from '../model/shared'
import {
  AlignFields,
  DistributeFields,
  GroupPositionFields,
  PositionFields,
  RotationField,
} from './arrange-fields'
import { LabelProperties } from './label-settings'
import { AlignmentSegments, ContentField, FontFields, TextBoxFields } from './text-fields'
import { ElementIssues, TypeFields } from './type-fields'

export function PropertiesPanel() {
  const selected = useSelectedElements()
  return (
    <aside
      aria-label={m.editor_properties()}
      className="flex w-75 shrink-0 flex-col gap-5 overflow-y-auto border-l p-4"
    >
      <Header selected={selected} />
      <PropertyFields />
    </aside>
  )
}

export function getSelectionTitle(
  document: LabelDocument,
  selected: readonly LabelElement[],
): string {
  const [first] = selected
  if (!first) return m.editor_label()
  const ids = selected.map((element) => element.id)
  if (isWholeGroup(document, ids)) return m.editor_group_of({ count: selected.length })
  return selected.length > 1
    ? m.editor_selected_count({ count: selected.length })
    : getElementTypeName(first.type)
}

function Header({ selected }: { selected: readonly LabelElement[] }) {
  const document = useDocument()
  return (
    <div className="flex h-8 items-center justify-between">
      <h2 className="text-sm font-semibold">{getSelectionTitle(document, selected)}</h2>
      {selected.length > 0 && <MoreMenu />}
    </div>
  )
}

function MoreMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.editor_more_options()}
            className="text-muted-foreground"
          >
            <EllipsisIcon strokeWidth={1.75} />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-60">
        <ElementMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** All properties of the selection, or of the label if nothing is selected. */
export function PropertyFields() {
  const selected = useSelectedElements()
  const [first] = selected
  if (!first) {
    return (
      <>
        <LabelProperties />
        <p className="text-[13px] text-muted-foreground">{m.editor_nothing_selected()}</p>
      </>
    )
  }
  // A new element must not get what was being typed for the previous one.
  if (selected.length === 1) return <ElementFields key={first.id} element={first} />
  return <GroupFields key={selected.map(({ id }) => id).join()} elements={selected} />
}

function ElementFields({ element }: { element: LabelElement }) {
  const isText = isTextLike(element)
  return (
    <>
      <ElementIssues id={element.id} />
      {element.type === 'text' && <ContentField element={element} />}
      <TypeFields element={element} />
      {isText && <TextStyleFields elements={[element]} />}
      <Separator />
      <PositionFields id={element.id} />
      {!element.locked && <AlignFields target="label" />}
      <RotationField elements={[element]} />
      <InvertField elements={[element]} />
      {isText && (
        <>
          <Separator />
          <TextBoxFields elements={[element]} />
        </>
      )}
      <LockField elements={[element]} />
    </>
  )
}

function TextStyleFields({ elements }: { elements: Parameters<typeof FontFields>[0]['elements'] }) {
  return (
    <>
      <FontFields elements={elements} />
      <Group label={m.editor_alignment()}>
        <AlignmentSegments elements={elements} />
      </Group>
    </>
  )
}

/** For several elements, grouped or not. */
function GroupFields({ elements }: { elements: readonly LabelElement[] }) {
  const document = useDocument()
  const texts = elements.filter(isTextLike)
  const isAllText = texts.length === elements.length
  let textFields: ReactNode = null
  if (isAllText) {
    textFields = (
      <>
        <TextStyleFields elements={texts} />
        <Separator />
      </>
    )
  }
  const ids = elements.map((element) => element.id)
  const movable = getMovableUnits(document, ids)
  return (
    <>
      {textFields}
      <GroupPositionFields elements={elements} />
      {movable.length > 0 && (
        <>
          <AlignFields target="label" />
          {getUnits(document, ids).length > 1 && <AlignFields target="selection" />}
          {movable.length > 2 && <DistributeFields />}
        </>
      )}
      <RotationField elements={elements} />
      <InvertField elements={elements} />
      {isAllText && (
        <>
          <Separator />
          <TextBoxFields elements={texts} />
        </>
      )}
      <LockField elements={elements} />
    </>
  )
}

function InvertField({ elements }: { elements: readonly LabelElement[] }) {
  const { store } = useEditorContext()
  const invertible = elements.flatMap((element) => ('invert' in element ? [element] : []))
  if (invertible.length === 0 || invertible.length < elements.length) return null
  const ids = elements.map((element) => element.id)
  return (
    <SwitchField
      label={m.editor_invert()}
      checked={getShared(invertible, 'invert')}
      onChange={(invert) => patchText(store, ids, { invert })}
    />
  )
}

function LockField({ elements }: { elements: readonly LabelElement[] }) {
  const { store } = useEditorContext()
  return (
    <SwitchField
      label={m.editor_locked()}
      hasPreview={false}
      checked={getShared(elements, 'locked')}
      onChange={(locked) =>
        store.patch(
          elements.map((element) => element.id),
          { locked },
        )
      }
    />
  )
}
