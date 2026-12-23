import { Link } from '@tanstack/react-router'
import { KeyboardIcon, PrinterIcon, Redo2Icon, Undo2Icon } from 'lucide-react'
import { Logo } from '@/components/layout/logo'
import { Button } from '@/components/ui/button'
import { PrinterStatus } from '@/features/print/printer-status'
import { m } from '@/paraglide/messages'
import { useEditor, useEditorContext } from './context'
import { IconButton } from './fields'
import { NameField } from './name-field'
import { SaveStatus, type SaveState } from './saving'

export interface HeaderProps {
  label: { id: string; name: string }
  saveState: SaveState
  isReachable: boolean
  onRetry: () => void
}

export function UndoRedoButtons({ className }: { className?: string }) {
  const { store } = useEditorContext()
  const canUndo = useEditor((state) => state.history.past.length > 0)
  const canRedo = useEditor((state) => state.history.future.length > 0)
  return (
    <>
      <IconButton
        icon={Undo2Icon}
        label={m.editor_undo()}
        shortcut="undo"
        disabled={!canUndo}
        className={className}
        onClick={() => store.undo()}
      />
      <IconButton
        icon={Redo2Icon}
        label={m.editor_redo()}
        shortcut="redo"
        disabled={!canRedo}
        className={className}
        onClick={() => store.redo()}
      />
    </>
  )
}

export function EditorHeader({ label, saveState, isReachable, onRetry }: HeaderProps) {
  const { openDialog } = useEditorContext()
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
      <Link to="/" aria-label={`metka — ${m.nav_labels()}`} className="shrink-0">
        <Logo />
      </Link>
      <span aria-hidden="true" className="text-border-strong">
        /
      </span>
      <nav aria-label={m.editor_breadcrumb()} className="flex min-w-0 items-center gap-1.5 text-sm">
        <Link to="/" className="whitespace-nowrap text-muted-foreground hover:text-foreground">
          {m.nav_labels()}
        </Link>
        <span aria-hidden="true" className="text-ring">
          /
        </span>
        <NameField id={label.id} name={label.name} disabled={!isReachable} />
      </nav>
      <SaveStatus state={saveState} onRetry={onRetry} />
      <div className="ml-2 flex gap-0.5 text-muted-foreground">
        <UndoRedoButtons />
      </div>
      <div className="flex-1" />
      <IconButton
        icon={KeyboardIcon}
        label={m.shortcuts_title()}
        shortcut="help"
        className="text-muted-foreground"
        onClick={() => openDialog('shortcuts')}
      />
      <PrinterStatus className="shrink-0" />
      <Button variant="outline" className="px-3.5 shadow-none" onClick={() => openDialog('export')}>
        {m.editor_export()}
      </Button>
      <Button className="gap-2 px-4" onClick={() => openDialog('print')}>
        <PrinterIcon strokeWidth={1.75} />
        {m.editor_print()}
      </Button>
    </header>
  )
}
