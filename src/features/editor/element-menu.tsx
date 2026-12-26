import {
  ArrowDownToLineIcon,
  ArrowUpToLineIcon,
  BringToFrontIcon,
  ClipboardPasteIcon,
  CopyIcon,
  CopyPlusIcon,
  EyeIcon,
  EyeOffIcon,
  GroupIcon,
  LayoutGridIcon,
  LockIcon,
  LockOpenIcon,
  type LucideIcon,
  PencilIcon,
  RotateCwIcon,
  ScissorsIcon,
  SendToBackIcon,
  SquareDashedMousePointerIcon,
  Trash2Icon,
  UngroupIcon,
} from 'lucide-react'
import { useEffect } from 'react'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { canGroup, isGrouped } from '@/lib/label'
import { m } from '@/paraglide/messages'
import { copySelected, pasteFromMenu } from './clipboard'
import {
  duplicateSelected,
  groupSelected,
  removeSelected,
  reorderSelected,
  rotateSelected,
  toggleHidden,
  toggleLocked,
  ungroupSelected,
} from './commands'
import {
  getHoverPreview,
  useDocument,
  useEditor,
  useEditorContext,
  useMediaQuery,
  useSelectedElements,
} from './context'
import { formatShortcut, type ShortcutId } from './shortcuts'

function Item(props: {
  icon: LucideIcon
  label: string
  shortcut?: ShortcutId
  onClick: () => void
  disabled?: boolean
  variant?: 'destructive'
  /** The click is shown on the canvas in advance. */
  hasPreview?: boolean
}) {
  const { icon: Icon, shortcut } = props
  const { store } = useEditorContext()
  const hasPreview = props.hasPreview && !props.disabled
  return (
    <DropdownMenuItem
      onClick={props.onClick}
      disabled={props.disabled}
      variant={props.variant}
      className="max-lg:min-h-11"
      {...getHoverPreview(store, hasPreview ? props.onClick : undefined)}
    >
      <Icon strokeWidth={1.75} />
      {props.label}
      {shortcut && (
        <DropdownMenuShortcut className="max-lg:hidden">
          {formatShortcut(shortcut)}
        </DropdownMenuShortcut>
      )}
    </DropdownMenuItem>
  )
}

/** What can be done with the selection. The same in the context menu and behind "More options". */
export function ElementMenuItems() {
  const { store, openDialog } = useEditorContext()
  const selected = useSelectedElements()
  const document = useDocument()
  const hasElements = document.elements.length > 0
  const isMultiSelect = useEditor((state) => state.multiSelect)
  const isTouch = useMediaQuery('(pointer: coarse)')
  const [first] = selected
  // A menu closed by a key is gone without the mouse having left it.
  useEffect(() => () => store.preview(null), [store])

  const paste = (
    <Item
      icon={ClipboardPasteIcon}
      label={m.editor_paste()}
      shortcut="paste"
      onClick={() => void pasteFromMenu(store)}
    />
  )
  const selectMore = isTouch && (
    <Item
      icon={SquareDashedMousePointerIcon}
      label={isMultiSelect ? m.editor_select_single() : m.editor_select_multiple()}
      onClick={() => store.setMultiSelect(!isMultiSelect)}
    />
  )

  if (!first) {
    return (
      <>
        {paste}
        <Item
          icon={SquareDashedMousePointerIcon}
          label={m.editor_select_all()}
          shortcut="select-all"
          disabled={!hasElements}
          onClick={() => store.selectAll()}
        />
        {selectMore}
        <Item
          icon={LayoutGridIcon}
          label={m.editor_insert_template()}
          onClick={() => openDialog('templates')}
        />
      </>
    )
  }

  const ids = selected.map((element) => element.id)
  const isGroupable = canGroup(document, ids)
  const isUngroupable = ids.some((id) => isGrouped(document, id))
  const isLocked = selected.every((element) => element.locked)
  const isHidden = selected.every((element) => element.hidden)
  return (
    <>
      {selected.length === 1 && first.type === 'text' && (
        <Item
          icon={PencilIcon}
          label={m.editor_edit_text()}
          shortcut="edit-text"
          disabled={isLocked || isHidden}
          // The menu gives the focus back when it closes; the text field has to come after that.
          onClick={() => setTimeout(() => store.startEditing(first.id), 50)}
        />
      )}
      <Item
        icon={ScissorsIcon}
        label={m.editor_cut()}
        shortcut="cut"
        disabled={isLocked}
        onClick={() => copySelected(store, true)}
      />
      <Item
        icon={CopyIcon}
        label={m.editor_copy()}
        shortcut="copy"
        onClick={() => copySelected(store)}
      />
      {paste}
      <Item
        icon={CopyPlusIcon}
        label={m.editor_duplicate()}
        shortcut="duplicate"
        onClick={() => duplicateSelected(store)}
      />
      {selectMore}
      <DropdownMenuSeparator />
      <Item
        icon={BringToFrontIcon}
        label={m.editor_bring_forward()}
        shortcut="forward"
        hasPreview
        onClick={() => reorderSelected(store, 'forward')}
      />
      <Item
        icon={SendToBackIcon}
        label={m.editor_send_backward()}
        shortcut="backward"
        hasPreview
        onClick={() => reorderSelected(store, 'backward')}
      />
      <Item
        icon={ArrowUpToLineIcon}
        label={m.editor_bring_to_front()}
        hasPreview
        onClick={() => reorderSelected(store, 'front')}
      />
      <Item
        icon={ArrowDownToLineIcon}
        label={m.editor_send_to_back()}
        hasPreview
        onClick={() => reorderSelected(store, 'back')}
      />
      <Item
        icon={RotateCwIcon}
        label={m.editor_rotate_90()}
        disabled={isLocked}
        hasPreview
        onClick={() => rotateSelected(store)}
      />
      <DropdownMenuSeparator />
      {isGroupable && (
        <Item
          icon={GroupIcon}
          label={m.editor_group()}
          shortcut="group"
          onClick={() => groupSelected(store)}
        />
      )}
      {isUngroupable && (
        <Item
          icon={UngroupIcon}
          label={m.editor_ungroup()}
          shortcut="ungroup"
          onClick={() => ungroupSelected(store)}
        />
      )}
      <Item
        icon={isLocked ? LockOpenIcon : LockIcon}
        label={isLocked ? m.editor_unlock() : m.editor_lock()}
        shortcut="lock"
        onClick={() => toggleLocked(store)}
      />
      <Item
        icon={isHidden ? EyeIcon : EyeOffIcon}
        label={isHidden ? m.editor_show() : m.editor_hide()}
        hasPreview
        onClick={() => toggleHidden(store)}
      />
      <Item
        icon={Trash2Icon}
        label={m.editor_delete()}
        shortcut="delete"
        variant="destructive"
        disabled={isLocked}
        onClick={() => removeSelected(store)}
      />
    </>
  )
}
