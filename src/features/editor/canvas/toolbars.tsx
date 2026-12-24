import {
  ContrastIcon,
  CopyPlusIcon,
  EllipsisIcon,
  Grid3x3Icon,
  Layers2Icon,
  LockIcon,
  LockOpenIcon,
  type LucideIcon,
  MinusIcon,
  PlusIcon,
  RotateCwIcon,
  ScanIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getElementTypeName, getIssueMessage, getLayerName } from '@/lib/label/names'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import {
  duplicateSelected,
  removeSelected,
  reorderSelected,
  rotateSelected,
  toggleLocked,
} from '../commands'
import { useDocument, useEditor, useEditorContext, useSelectedElements } from '../context'
import { ElementMenuItems } from '../element-menu'
import { IconButton } from '../fields'
import { toPercent } from '../model/viewport'
import type { ShortcutId } from '../shortcuts'
import { useIssues } from '../use-issues'

const bar =
  'absolute left-1/2 z-10 flex -translate-x-1/2 items-center rounded-lg border bg-background p-1 shadow-[0_2px_8px_rgb(0_0_0/0.06)]'
const divider = <span className="h-5 w-px bg-border" />

/** Actions for the selection, above the label. */
export function SelectionToolbar() {
  const { store } = useEditorContext()
  const selected = useSelectedElements()
  const [first] = selected
  if (!first) return null
  const isLocked = selected.every((element) => element.locked)
  return (
    <div role="toolbar" aria-label={m.editor_selection()} className={cn(bar, 'top-4 gap-0.5')}>
      <span className="px-2 text-xs whitespace-nowrap text-muted-foreground">
        {selected.length > 1
          ? m.editor_selected_count({ count: selected.length })
          : getElementTypeName(first.type)}
      </span>
      {divider}
      <IconButton
        icon={CopyPlusIcon}
        label={m.editor_duplicate()}
        shortcut="duplicate"
        onClick={() => duplicateSelected(store)}
      />
      <IconButton
        icon={RotateCwIcon}
        label={m.editor_rotate_90()}
        disabled={isLocked}
        hasPreview
        onClick={() => rotateSelected(store)}
      />
      <IconButton
        icon={Layers2Icon}
        label={m.editor_bring_forward()}
        shortcut="forward"
        hasPreview
        onClick={() => reorderSelected(store, 'forward')}
      />
      <IconButton
        icon={isLocked ? LockIcon : LockOpenIcon}
        label={isLocked ? m.editor_unlock() : m.editor_lock()}
        shortcut="lock"
        className={isLocked ? 'text-selection' : undefined}
        onClick={() => toggleLocked(store)}
      />
      <IconButton
        icon={Trash2Icon}
        label={m.editor_delete()}
        shortcut="delete"
        disabled={isLocked}
        className="text-destructive hover:text-destructive"
        onClick={() => removeSelected(store)}
      />
    </div>
  )
}

/** The same for phones: inverted, and with the rest of the actions behind the last button. */
export function MobileSelectionToolbar() {
  const { store } = useEditorContext()
  const selected = useSelectedElements()
  const isMultiSelect = useEditor((state) => state.multiSelect)
  if (selected.length === 0 && !isMultiSelect) return null
  const isLocked = selected.length > 0 && selected.every((element) => element.locked)
  const button =
    'size-11 rounded-md text-background hover:bg-background/15 hover:text-background dark:hover:bg-background/15 [&_svg]:size-4.5!'
  return (
    <div
      role="toolbar"
      aria-label={m.editor_selection()}
      className="absolute top-4 left-1/2 z-10 flex -translate-x-1/2 gap-0.5 rounded-xl bg-primary p-1 shadow-[0_6px_16px_-6px_rgb(0_0_0/0.4)]"
    >
      {isMultiSelect && (
        <Button
          variant="ghost"
          className={cn(button, 'w-auto px-3 text-[13px]')}
          onClick={() => store.setMultiSelect(false)}
        >
          {m.editor_done_count({ count: selected.length })}
        </Button>
      )}
      <IconButton
        icon={CopyPlusIcon}
        label={m.editor_duplicate()}
        className={button}
        disabled={selected.length === 0}
        onClick={() => duplicateSelected(store)}
      />
      <IconButton
        icon={RotateCwIcon}
        label={m.editor_rotate_90()}
        className={button}
        disabled={isLocked || selected.length === 0}
        hasPreview
        onClick={() => rotateSelected(store)}
      />
      <IconButton
        icon={isLocked ? LockIcon : LockOpenIcon}
        label={isLocked ? m.editor_unlock() : m.editor_lock()}
        className={button}
        disabled={selected.length === 0}
        onClick={() => toggleLocked(store)}
      />
      {!isMultiSelect && (
        <IconButton
          icon={Trash2Icon}
          label={m.editor_delete()}
          className={button}
          disabled={isLocked}
          onClick={() => removeSelected(store)}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              aria-label={m.editor_more_options()}
              className={cn(button, 'aria-expanded:bg-background/15 aria-expanded:text-background')}
            >
              <EllipsisIcon strokeWidth={1.75} />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-60">
          <ElementMenuItems />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** Button with an icon, and its text next to it where the canvas is wide enough. */
function ViewButton(props: {
  icon: LucideIcon
  label: string
  shortcut: ShortcutId
  isPressed?: boolean
  onClick: () => void
}) {
  return (
    <IconButton
      icon={props.icon}
      label={props.label}
      shortcut={props.shortcut}
      tooltipSide="top"
      size="sm"
      aria-pressed={props.isPressed}
      className="px-2.5 text-[13px] font-normal aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80 dark:aria-pressed:bg-primary dark:aria-pressed:hover:bg-primary/80"
      onClick={props.onClick}
    >
      <span className="hidden @min-[600px]:inline">{props.label}</span>
    </IconButton>
  )
}

export function ZoomToolbar() {
  const { store } = useEditorContext()
  const percent = useEditor((state) => toPercent(state.view.scale))
  const showGrid = useEditor((state) => state.showGrid)
  const isPreview = useEditor((state) => state.preview)
  return (
    <div role="toolbar" aria-label={m.editor_view()} className={cn(bar, 'bottom-5 gap-1')}>
      <IconButton
        icon={MinusIcon}
        label={m.editor_zoom_out()}
        shortcut="zoom-out"
        tooltipSide="top"
        onClick={() => store.zoomStep(-1)}
      />
      <Button
        variant="ghost"
        size="sm"
        aria-label={m.editor_zoom_100({ percent })}
        className="w-12 px-0 text-[13px] font-normal tabular-nums"
        onClick={() => store.zoomTo(10)}
      >
        {percent}%
      </Button>
      <IconButton
        icon={PlusIcon}
        label={m.editor_zoom_in()}
        shortcut="zoom-in"
        tooltipSide="top"
        onClick={() => store.zoomStep(1)}
      />
      {divider}
      <ViewButton
        icon={ScanIcon}
        label={m.editor_zoom_fit()}
        shortcut="zoom-fit"
        onClick={() => store.zoomToFit()}
      />
      {divider}
      <ViewButton
        icon={Grid3x3Icon}
        label={m.editor_grid()}
        shortcut="grid"
        isPressed={showGrid}
        onClick={() => store.setShowGrid(!showGrid)}
      />
      <ViewButton
        icon={ContrastIcon}
        label={m.editor_preview()}
        shortcut="preview"
        isPressed={isPreview}
        onClick={() => store.setPreview(!isPreview)}
      />
    </div>
  )
}

/** Number of problems with the label; opens the list. */
export function IssuesButton({ className }: { className?: string }) {
  const { store } = useEditorContext()
  const document = useDocument()
  const issues = useIssues()
  if (issues.length === 0) return null
  const hasError = issues.some((issue) => issue.severity === 'error')
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            aria-label={m.editor_issues_count({ count: issues.length })}
            className={cn(
              'z-10 h-10 gap-1.5 bg-background px-3 text-[13px] tabular-nums shadow-[0_2px_8px_rgb(0_0_0/0.06)] dark:bg-background',
              hasError ? 'text-destructive' : 'text-amber-700 dark:text-amber-400',
              className,
            )}
          >
            <TriangleAlertIcon strokeWidth={1.75} />
            {issues.length}
          </Button>
        }
      />
      <PopoverContent align="end" className="w-80 gap-2 p-2">
        <h2 className="px-2 pt-1 text-[13px] font-semibold">{m.editor_issues()}</h2>
        <ul className="flex max-h-80 flex-col overflow-y-auto">
          {issues.map(({ elementId, code }) => {
            const element = document.elements.find(({ id }) => id === elementId)
            return (
              <li key={`${elementId}:${code}`}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-0.5 rounded-sm px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                  onClick={() => store.select([elementId])}
                >
                  <span className="max-w-full truncate text-[13px] font-medium">
                    {element && getLayerName(element)}
                  </span>
                  <span className="text-xs text-muted-foreground">{getIssueMessage(code)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
