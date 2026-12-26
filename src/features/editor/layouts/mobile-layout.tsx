import { Link } from '@tanstack/react-router'
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronUpIcon,
  EllipsisIcon,
  FileOutputIcon,
  LayersIcon,
  LayoutGridIcon,
  type LucideIcon,
  PrinterIcon,
  Redo2Icon,
  SearchIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react'
import { type PointerEvent, type ReactNode, useId, useRef, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from '@/components/ui/drawer'
import { Separator } from '@/components/ui/separator'
import { PrinterStatus } from '@/features/print/printer-status'
import { type ElementType, isTextLike } from '@/lib/label'
import { getElementTypeName, getSizeName } from '@/lib/label/names'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { IssuesButton, MobileSelectionToolbar } from '../canvas/toolbars'
import { removeSelected } from '../commands'
import {
  useDocument,
  useEditor,
  useEditorContext,
  useMediaQuery,
  useSelectedElements,
} from '../context'
import { elementIcons } from '../element-types'
import { Field, SwitchField } from '../fields'
import type { HeaderProps } from '../header'
import { toPercent } from '../model/viewport'
import { NameInput, useRename } from '../name-field'
import { AlignFields } from '../panels/arrange-fields'
import {
  ContentScalingField,
  LabelProperties,
  OrientationField,
  SizeField,
} from '../panels/label-settings'
import { LayersList } from '../panels/layers'
import { getSelectionTitle, PropertyFields } from '../panels/properties'
import { CompactTextFields } from '../panels/text-fields'
import { ElementIssues, TypeFields } from '../panels/type-fields'
import { getSaveStatusText } from '../saving'
import { useIssues } from '../use-issues'

/** Room for the toolbar and the rotate handle above, and the buttons below the label. */
export const mobileInsets = { top: 104, right: 20, bottom: 88, left: 20 }
/** For phones held sideways, where the buttons are next to the label. */
export const shortInsets = { top: 96, right: 72, bottom: 20, left: 72 }

type Sheet = 'label' | 'layers' | 'more'

interface MobileLayoutProps extends HeaderProps {
  canvas: ReactNode
  banner: ReactNode
  /** The sheet with the properties shows all of them. */
  isExpanded: boolean
  onExpandedChange: (isExpanded: boolean) => void
}

export function MobileLayout(props: MobileLayoutProps) {
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const close = () => setSheet(null)
  return (
    <div className="flex h-dvh flex-col overflow-hidden overscroll-none pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <MobileHeader {...props} onOpenLabel={() => setSheet('label')} />
      {props.banner}
      <div className="flex min-h-0 flex-1 flex-col [@media(max-height:500px)]:flex-row">
        <main
          aria-label={m.editor_canvas()}
          className="relative min-h-45 min-w-0 flex-1 bg-zinc-50 [@media(max-height:500px)]:min-h-0 dark:bg-zinc-900"
        >
          {props.canvas}
          <MobileSelectionToolbar />
          {/* Below the label, where nothing of it can be covered. */}
          <div className="absolute bottom-8 left-4 z-10 flex gap-2 [@media(max-height:500px)]:bottom-3">
            <Button
              variant="outline"
              className="h-11 rounded-lg bg-background px-3 text-[13px] shadow-none dark:bg-background"
              onClick={() => setSheet('layers')}
            >
              <LayersIcon className="size-4.5" strokeWidth={1.75} />
              {m.editor_layers()}
            </Button>
            <IssuesButton className="h-11 rounded-lg shadow-none" />
          </div>
          <ZoomButton />
        </main>
        <PropertySheet isExpanded={props.isExpanded} onExpandedChange={props.onExpandedChange} />
      </div>
      <AddBar onMore={() => setSheet('more')} />

      <BottomSheet
        isOpen={sheet === 'layers'}
        onClose={close}
        title={m.editor_layers()}
        description={m.editor_layers_hint()}
      >
        <LayersList isLarge />
      </BottomSheet>
      <BottomSheet isOpen={sheet === 'more'} onClose={close} title={m.editor_more_elements()}>
        <MoreElements onClose={close} />
      </BottomSheet>
      <BottomSheet isOpen={sheet === 'label'} onClose={close} title={m.editor_label()}>
        <LabelSheet label={props.label} canSave={props.canSave} onClose={close} />
      </BottomSheet>
    </div>
  )
}

const headerButton = 'size-11 rounded-lg [&_svg]:size-5!'

function MobileHeader({
  label,
  saveState,
  onRetry,
  onOpenLabel,
}: HeaderProps & { onOpenLabel: () => void }) {
  const { store, openDialog } = useEditorContext()
  const document = useDocument()
  const { units } = useSettings().settings
  const canUndo = useEditor((state) => state.history.past.length > 0)
  const canRedo = useEditor((state) => state.history.future.length > 0)
  const hasProblem = saveState.status === 'error' || saveState.status === 'conflict'
  return (
    <header className="flex h-15 shrink-0 items-center gap-1 border-b px-2">
      <Link
        to="/"
        aria-label={m.editor_back()}
        className={cn(buttonVariants({ variant: 'ghost' }), headerButton)}
      >
        <ChevronLeftIcon strokeWidth={1.75} />
      </Link>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpenLabel}
        className="flex h-12 min-w-0 flex-1 flex-col justify-center rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="flex max-w-full items-center gap-1">
          <span className="truncate text-[15px] font-semibold">{label.name}</span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </span>
        <output
          className={cn('truncate text-xs text-muted-foreground', hasProblem && 'text-destructive')}
        >
          {getSaveStatusText(saveState)} · {getSizeName(document.label, units)}
        </output>
      </button>
      {saveState.status === 'error' && (
        <Button variant="outline" size="sm" className="h-11" onClick={onRetry}>
          {m.action_retry()}
        </Button>
      )}
      <Button
        variant="ghost"
        aria-label={m.editor_undo()}
        disabled={!canUndo}
        className={headerButton}
        onClick={() => store.undo()}
      >
        <Undo2Icon strokeWidth={1.75} />
      </Button>
      {canRedo && (
        <Button
          variant="ghost"
          aria-label={m.editor_redo()}
          className={cn(headerButton, '-ml-1')}
          onClick={() => store.redo()}
        >
          <Redo2Icon strokeWidth={1.75} />
        </Button>
      )}
      <Button className="ml-1 h-11 gap-1.5 rounded-lg px-3.5" onClick={() => openDialog('print')}>
        <PrinterIcon className="size-4.5" strokeWidth={1.75} />
        {m.editor_print()}
      </Button>
    </header>
  )
}

/** Shows the zoom; tapping it fits the label to the screen. */
function ZoomButton() {
  const { store } = useEditorContext()
  const percent = useEditor((state) => toPercent(state.view.scale))
  const isUntouched = useEditor((state) => state.autoFit)
  const hasIssues = useIssues().length > 0
  // There is no room for the hint next to the issues, or when the phone is held sideways.
  const isShort = useMediaQuery('(max-height: 500px)')
  const hasHint = isUntouched && !isShort && !hasIssues
  return (
    <Button
      variant="outline"
      // Contains what is visible, for those who control the page by voice.
      aria-label={
        hasHint ? m.editor_pinch_to_zoom_fit({ percent }) : m.editor_zoom_fit_from({ percent })
      }
      className="absolute right-4 bottom-8 [@media(max-height:500px)]:bottom-3 z-10 h-11 rounded-lg bg-background px-3 text-[13px] font-normal tabular-nums shadow-none dark:bg-background"
      onClick={() => store.zoomToFit()}
    >
      {hasHint ? m.editor_pinch_to_zoom({ percent }) : `${percent}%`}
    </Button>
  )
}

const SWIPE_DISTANCE = 24

/** Properties of the selection between the canvas and the toolbar; the canvas stays usable. */
function PropertySheet(props: Pick<MobileLayoutProps, 'isExpanded' | 'onExpandedChange'>) {
  const { isExpanded, onExpandedChange } = props
  const { store } = useEditorContext()
  const document = useDocument()
  const selected = useSelectedElements()
  const swipeStart = useRef<number | null>(null)
  if (selected.length === 0) return null

  const onSwipeEnd = (event: PointerEvent) => {
    const start = swipeStart.current
    swipeStart.current = null
    if (start === null) return
    const distance = event.clientY - start
    if (Math.abs(distance) < SWIPE_DISTANCE) return
    if (distance < 0) onExpandedChange(true)
    else if (isExpanded) onExpandedChange(false)
    else store.select([])
  }
  const label = isExpanded ? m.editor_fewer_properties() : m.editor_all_properties()
  const ExpandIcon = isExpanded ? ChevronDownIcon : ChevronUpIcon
  return (
    <section
      aria-label={m.editor_properties()}
      className="relative z-10 -mt-4 flex shrink-0 flex-col rounded-t-3xl border-t bg-background shadow-[0_-6px_20px_-10px_rgb(0_0_0/0.15)] [@media(max-height:500px)]:mt-0 [@media(max-height:500px)]:w-80 [@media(max-height:500px)]:rounded-none [@media(max-height:500px)]:border-t-0 [@media(max-height:500px)]:border-l [@media(max-height:500px)]:shadow-none"
    >
      <div
        className="flex shrink-0 touch-none flex-col px-4 pt-2"
        onPointerDown={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) return
          swipeStart.current = event.clientY
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerUp={onSwipeEnd}
        onPointerCancel={() => {
          swipeStart.current = null
        }}
      >
        <span aria-hidden="true" className="h-1 w-9 self-center rounded-full bg-border-strong" />
        <div className="flex h-13 items-center gap-1">
          <h2 className="flex-1 text-[15px] font-semibold">
            {getSelectionTitle(document, selected)}
          </h2>
          <Button
            variant="ghost"
            aria-expanded={isExpanded}
            className="h-11 gap-1 rounded-lg px-2.5 text-[13px] text-muted-foreground"
            onClick={() => onExpandedChange(!isExpanded)}
          >
            {label}
            <ExpandIcon strokeWidth={1.75} />
          </Button>
          <Button
            variant="ghost"
            aria-label={m.editor_delete()}
            disabled={selected.every((element) => element.locked)}
            className="size-11 rounded-lg text-muted-foreground"
            onClick={() => removeSelected(store)}
          >
            <Trash2Icon className="size-4.5" strokeWidth={1.75} />
          </Button>
        </div>
      </div>
      <div
        className={cn(
          'flex flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 pt-0.5 pb-4',
          isExpanded ? 'h-[46dvh] gap-5' : 'max-h-[34dvh]',
          '[@media(max-height:500px)]:h-auto [@media(max-height:500px)]:max-h-none [@media(max-height:500px)]:flex-1',
        )}
      >
        {isExpanded ? <PropertyFields /> : <CompactFields />}
      </div>
    </section>
  )
}

function CompactFields() {
  const selected = useSelectedElements()
  const [first] = selected
  if (!first) return null
  if (selected.every(isTextLike) && (first.type === 'text' || selected.length > 1)) {
    return (
      <>
        <CompactTextFields elements={selected.filter(isTextLike)} />
        {selected.length === 1 && <ElementIssues id={first.id} />}
      </>
    )
  }
  if (selected.length > 1) return <AlignFields target="label" />
  return (
    <>
      <ElementIssues id={first.id} />
      <TypeFields key={first.id} element={first} />
      {isTextLike(first) && <CompactTextFields elements={[first]} />}
    </>
  )
}

const mainTypes = ['text', 'barcode', 'qr', 'image', 'shape'] as const satisfies ElementType[]
const moreTypes = ['icon', 'date', 'serial', 'line'] as const satisfies ElementType[]

function AddBar({ onMore }: { onMore: () => void }) {
  const { addElement } = useEditorContext()
  const selected = useSelectedElements()
  const type = selected.length === 1 ? selected[0]?.type : undefined
  return (
    <nav
      aria-label={m.editor_add_element()}
      className="relative z-10 flex shrink-0 items-center gap-1 border-t bg-background px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {mainTypes.map((name) => (
        <BarButton
          key={name}
          icon={elementIcons[name]}
          label={name === 'barcode' ? m.editor_barcode_short() : getElementTypeName(name)}
          isActive={type === name}
          onClick={() => addElement(name)}
        />
      ))}
      <BarButton
        icon={EllipsisIcon}
        label={m.editor_more()}
        isActive={type !== undefined && moreTypes.some((name) => name === type)}
        onClick={onMore}
      />
    </nav>
  )
}

function BarButton(props: {
  icon: LucideIcon
  label: string
  isActive: boolean
  onClick: () => void
}) {
  const Icon = props.icon
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={cn(
        'flex h-15 min-w-0 flex-1 flex-col [@media(max-height:500px)]:h-11 [@media(max-height:500px)]:gap-0.5 items-center justify-center gap-1 rounded-xl text-[11px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        props.isActive ? 'bg-muted font-semibold' : 'text-muted-foreground active:bg-muted',
      )}
    >
      <Icon className="size-5" strokeWidth={1.75} />
      <span className="max-w-full truncate">{props.label}</span>
    </button>
  )
}

function BottomSheet(props: {
  isOpen: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <Drawer open={props.isOpen} onOpenChange={(isOpen) => !isOpen && props.onClose()}>
      <DrawerContent className="data-[swipe-direction=down]:rounded-t-[20px]">
        <span
          aria-hidden="true"
          className="mt-2 mb-2 h-1 w-9 shrink-0 self-center rounded-full bg-border-strong"
        />
        <div className="flex shrink-0 items-center justify-between px-4 pb-1">
          <DrawerTitle className="text-[17px] font-semibold">{props.title}</DrawerTitle>
          <DrawerClose render={<Button variant="secondary" className="h-11 rounded-lg px-3.5" />}>
            {m.editor_done()}
          </DrawerClose>
        </div>
        {props.description && (
          <DrawerDescription className="px-4 pb-2 text-[13px]">
            {props.description}
          </DrawerDescription>
        )}
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-1 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
          {props.children}
        </div>
      </DrawerContent>
    </Drawer>
  )
}

const sheetAction = 'h-12 justify-start gap-3 rounded-lg px-3 text-[15px] font-normal'

function MoreElements({ onClose }: { onClose: () => void }) {
  const { addElement, openDialog } = useEditorContext()
  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        {moreTypes.map((type) => {
          const Icon = elementIcons[type]
          return (
            <Button
              key={type}
              variant="outline"
              className="h-18 flex-col gap-1.5 rounded-lg text-xs font-normal shadow-none"
              onClick={() => {
                onClose()
                addElement(type)
              }}
            >
              <Icon className="size-5" strokeWidth={1.75} />
              {getElementTypeName(type)}
            </Button>
          )
        })}
      </div>
      <Button
        variant="ghost"
        className={sheetAction}
        onClick={() => {
          onClose()
          openDialog('templates')
        }}
      >
        <LayoutGridIcon className="size-5" strokeWidth={1.75} />
        {m.editor_insert_template()}
      </Button>
    </>
  )
}

/** What the header and the side panels offer on desktop. */
function LabelSheet(props: Pick<HeaderProps, 'label' | 'canSave'> & { onClose: () => void }) {
  const { store, openDialog } = useEditorContext()
  const showGrid = useEditor((state) => state.showGrid)
  const isPreview = useEditor((state) => state.preview)
  const rename = useRename(props.label.id)
  const nameId = useId()
  const open = (dialog: 'export' | 'search') => () => {
    props.onClose()
    openDialog(dialog)
  }
  return (
    <>
      <Field label={m.editor_label_name()} htmlFor={nameId}>
        <NameInput
          id={nameId}
          name={props.label.name}
          disabled={!props.canSave}
          onDone={(name) => name && rename.mutate({ id: props.label.id, name })}
          className="h-11 rounded-lg px-3 font-normal"
        />
      </Field>
      <SizeField />
      <OrientationField />
      <ContentScalingField />
      <LabelProperties />
      <Separator />
      <div className="flex flex-col">
        <SwitchField
          label={m.editor_grid()}
          hasPreview={false}
          checked={showGrid}
          onChange={(checked) => store.setShowGrid(checked)}
        />
        <SwitchField
          label={m.editor_preview()}
          hasPreview={false}
          checked={isPreview}
          onChange={(checked) => store.setPreview(checked)}
        />
      </div>
      <PrinterStatus className="h-11 self-start" />
      <div className="-mx-3 flex flex-col">
        <Button variant="ghost" className={sheetAction} onClick={open('export')}>
          <FileOutputIcon className="size-5" strokeWidth={1.75} />
          {m.editor_export()}
        </Button>
        <Button variant="ghost" className={sheetAction} onClick={open('search')}>
          <SearchIcon className="size-5" strokeWidth={1.75} />
          {m.editor_open_other()}
        </Button>
      </div>
    </>
  )
}
