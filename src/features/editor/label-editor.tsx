import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExportDialog } from '@/features/export/export-dialog'
import { LabelSizeDialog } from '@/features/label-size/label-size-dialog'
import { PrintDialog } from '@/features/print/print-dialog'
import { type ElementType, getElement, type LabelDocument, type LabelElement } from '@/lib/label'
import { createLocalizedElement } from '@/lib/label/names'
import {
  areFontsLoaded,
  areImagesLoaded,
  ensureFontsLoaded,
  ensureImagesLoaded,
  reflowDocument,
} from '@/lib/label/render'
import { useLabelAutosave } from '@/lib/labels'
import { type CanvasHandle, EditorCanvas } from './canvas/editor-canvas'
import {
  addElement as insertElement,
  addElementOfType,
  addImageFiles,
  duplicateSelected,
  groupSelected,
  nudgeSelected,
  removeSelected,
  reorderSelected,
  replaceImage,
  toggleLocked,
  ungroupSelected,
} from './commands'
import {
  EditorContext,
  type EditorContextValue,
  useDocument,
  useDocumentTitle,
  useMediaQuery,
} from './context'
import { IconDialog } from './dialogs/icon-dialog'
import { SearchDialog } from './dialogs/search-dialog'
import { ShortcutsDialog } from './dialogs/shortcuts-dialog'
import { TemplatesDialog } from './dialogs/templates-dialog'
import type { EditorDialog } from './dialogs/types'
import { DesktopLayout, desktopInsets } from './layouts/desktop-layout'
import { MobileLayout, mobileInsets, shortInsets } from './layouts/mobile-layout'
import { EditorStore } from './model/store'
import { isAboutDocument } from './save-retry'
import { ConflictDialog, LeaveGuard, SaveBanner, useSaving } from './saving'
import { type OpenedLabel, useCopy } from './use-copy'
import { useFocusFallback } from './use-focus-fallback'
import { type RunShortcut, useEditorKeyboard } from './use-keyboard'

const GRID_KEY = 'metka-editor-grid'
const NUDGE_MM = 0.1
const NUDGE_MORE_MM = 1

function loadMissing(document: LabelDocument): Promise<unknown> | null {
  if (areFontsLoaded(document) && areImagesLoaded(document)) return null
  // Settled: a font that cannot be loaded must not hide a picture that can.
  return Promise.allSettled([ensureFontsLoaded(document), ensureImagesLoaded(document)])
}

function readShowGrid(): boolean {
  try {
    return localStorage.getItem(GRID_KEY) !== 'false'
  } catch {
    return true
  }
}

interface LabelEditorProps {
  /** Read on the first render only; give the component a `key`. */
  label: OpenedLabel
  name: string
  onReplace: (label: OpenedLabel) => void
}

/** The editor for a label whose document has been through `prepareLabel`. */
export function LabelEditor({ label, name, onReplace }: LabelEditorProps) {
  const { autosave, state: saveState } = useLabelAutosave(label, { isAboutDocument })
  const [store] = useState(
    () =>
      new EditorStore({
        document: label.document,
        onChange: autosave.schedule,
        reflow: (document) => reflowDocument(document),
        load: loadMissing,
        showGrid: readShowGrid(),
      }),
  )
  const saving = useSaving(autosave, saveState)
  const copy = useCopy({ label, autosave, saveState, onReplace })
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const isShort = useMediaQuery('(max-height: 500px)')
  const [dialog, setDialog] = useState<EditorDialog | null>(null)
  const [isExpanded, setExpanded] = useState(false)
  const [iconTargets, setIconTargets] = useState<readonly string[]>([])
  const canvas = useRef<CanvasHandle>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const replacedImage = useRef<string | null>(null)
  // Not twice with a double click, while the dialog closes.
  const isIconPicked = useRef(false)
  useDocumentTitle(`${name} · Metka`)

  useEffect(() => {
    let saved = store.getState().showGrid
    return store.subscribe(() => {
      const { showGrid } = store.getState()
      if (showGrid === saved) return
      saved = showGrid
      try {
        localStorage.setItem(GRID_KEY, String(showGrid))
      } catch {
        // Storage can be blocked; the choice is then forgotten.
      }
    })
  }, [store])

  const focusCanvas = useCallback(() => canvas.current?.focus(), [])
  useFocusFallback(focusCanvas)
  const context = useMemo((): EditorContextValue => {
    const pickFile = (replacedId: string | null) => {
      replacedImage.current = replacedId
      fileInput.current?.click()
    }
    const pickIcon = (ids: readonly string[]) => {
      isIconPicked.current = false
      setIconTargets(ids)
      setDialog('icon')
    }
    return {
      store,
      focusCanvas,
      openDialog: setDialog,
      pickImage: pickFile,
      pickIcon,
      addElement: (type: ElementType) => {
        store.finishEditing()
        if (type === 'image') return pickFile(null)
        if (type === 'icon') return pickIcon([])
        if (!addElementOfType(store, type)) return
        focusCanvas()
        const [added] = store.selection
        // On phones the keyboard would cover the label at once; the text is in the sheet there.
        if (type === 'text' && isDesktop && added) store.startEditing(added)
      },
    }
  }, [store, isDesktop, focusCanvas])

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    // So that the same file can be chosen again.
    event.target.value = ''
    const [first] = files
    const replacedId = replacedImage.current
    if (replacedId === null) void addImageFiles(store, files)
    else if (first) void replaceImage(store, replacedId, first)
    context.focusCanvas()
  }

  const onPickIcon = (icon: string) => {
    if (isIconPicked.current) return
    isIconPicked.current = true
    if (iconTargets.length > 0) store.patch(iconTargets, { icon })
    else insertElement(store, { ...createLocalizedElement('icon'), icon })
    setDialog(null)
  }

  const onEdit = useCallback(
    (element: LabelElement) => {
      if (element.type === 'text') return store.startEditing(element.id)
      setExpanded(true)
      // After the sheet has been expanded.
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('[data-primary-field]')?.focus()
      })
    },
    [store],
  )

  const run: RunShortcut = (id, event) => {
    // During a drag they only end it, rather than change the document under the pointer.
    if ((id === 'undo' || id === 'redo') && canvas.current?.cancel()) return true
    const { selection } = store
    const hasSelection = selection.length > 0
    switch (id) {
      case 'undo':
        store.undo()
        return true
      case 'redo':
        store.redo()
        return true
      case 'duplicate':
        duplicateSelected(store)
        return true
      case 'delete':
        removeSelected(store)
        return hasSelection
      case 'select-all':
        store.selectAll()
        return true
      case 'edit-text': {
        const element = getElement(store.document, selection[0] ?? '')
        if (!element || selection.length > 1) return false
        onEdit(element)
        return true
      }
      case 'add-text':
        context.addElement('text')
        return true
      case 'add-barcode':
        context.addElement('barcode')
        return true
      case 'add-qr':
        context.addElement('qr')
        return true
      case 'add-image':
        context.addElement('image')
        return true
      case 'add-shape':
        context.addElement('shape')
        return true
      case 'nudge':
      case 'nudge-more': {
        if (!hasSelection) return false
        const step = id === 'nudge' ? NUDGE_MM : NUDGE_MORE_MM
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        nudgeSelected(store, dx, dy)
        return true
      }
      case 'forward':
      case 'backward':
        reorderSelected(store, id)
        return true
      case 'group':
        groupSelected(store)
        return true
      case 'ungroup':
        ungroupSelected(store)
        return true
      case 'lock':
        toggleLocked(store)
        return true
      case 'zoom-in':
        store.zoomStep(1)
        return true
      case 'zoom-out':
        store.zoomStep(-1)
        return true
      case 'zoom-fit':
        store.zoomToFit()
        return true
      case 'grid':
        store.setShowGrid(!store.getState().showGrid)
        return true
      case 'preview':
        store.setPreview(!store.getState().preview)
        return true
      case 'print':
        setDialog('print')
        return true
      case 'search':
        setDialog('search')
        return true
      case 'help':
        setDialog('shortcuts')
        return true
      // Clipboard events and the canvas take care of these.
      case 'cut':
      case 'copy':
      case 'paste':
      case 'pan':
        return false
    }
  }
  const onEscape = () => {
    if (canvas.current?.cancel()) return true
    if (store.getState().multiSelect) {
      store.setMultiSelect(false)
      return true
    }
    if (store.selection.length === 0) return false
    store.select([])
    return true
  }
  useEditorKeyboard(store, run, onEscape)

  const onRetry = () => void autosave.retry()
  const layout = {
    label: { id: label.id, name },
    saveState,
    canSave: saving.server === 'ok',
    onRetry,
    banner: (
      <SaveBanner
        copy={copy}
        copyDate={label.updatedAt}
        autosave={autosave}
        state={saveState}
        {...saving}
        name={name}
        onRetry={onRetry}
      />
    ),
    canvas: (
      <EditorCanvas
        ref={canvas}
        insets={isDesktop ? desktopInsets : isShort ? shortInsets : mobileInsets}
        showRulers={isDesktop}
        onEdit={onEdit}
      />
    ),
  }
  const forDialog = (id: EditorDialog) => ({
    open: dialog === id,
    onOpenChange: (open: boolean) => setDialog(open ? id : null),
  })

  return (
    <EditorContext value={context}>
      {isDesktop ? (
        <DesktopLayout {...layout} />
      ) : (
        <MobileLayout {...layout} isExpanded={isExpanded} onExpandedChange={setExpanded} />
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="image-input"
        onChange={onFiles}
      />
      <DocumentDialogs id={label.id} name={name} store={store} forDialog={forDialog} />
      <ShortcutsDialog {...forDialog('shortcuts')} />
      <SearchDialog {...forDialog('search')} labelId={label.id} />
      <TemplatesDialog {...forDialog('templates')} />
      <IconDialog
        {...forDialog('icon')}
        current={iconTargets.length > 0 ? getIcon(store, iconTargets[0]) : undefined}
        onPick={onPickIcon}
      />
      <ConflictDialog state={saveState} autosave={autosave} />
      <LeaveGuard autosave={autosave} />
    </EditorContext>
  )
}

function getIcon(store: EditorStore, id: string | undefined): string | undefined {
  const element = id === undefined ? undefined : getElement(store.document, id)
  return element?.type === 'icon' ? element.icon : undefined
}

/** Dialogs of other features. They get the document as it is in memory, saved or not. */
function DocumentDialogs(props: {
  id: string
  name: string
  store: EditorStore
  forDialog: (id: EditorDialog) => { open: boolean; onOpenChange: (open: boolean) => void }
}) {
  const { id, name, store, forDialog } = props
  const print = forDialog('print')
  const size = forDialog('size')
  const exporting = forDialog('export')
  const current = useDocument()
  const label = { id, name, document: current }
  return (
    <>
      <PrintDialog {...print} label={label} />
      <ExportDialog {...exporting} label={label} />
      {size.open && (
        <LabelSizeDialog
          {...size}
          mode="edit"
          initial={current.label}
          onSubmit={(definition) => {
            store.resizeLabel(definition)
            size.onOpenChange(false)
          }}
        />
      )}
    </>
  )
}
