import { FileJsonIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useCreateLabel } from '@/features/home/create-label'
import { LabelSizeDialog } from '@/features/label-size/label-size-dialog'
import {
  type BackupFile,
  type DocumentErrorCode,
  MAX_FILE_LENGTH,
  parseMetkaFile,
} from '@/lib/label'
import { m } from '@/paraglide/messages'
import { type AppActions, AppActionsContext } from './app-actions-context'
import { CommandPalette } from './command-palette'
import { ImportDialog } from './import-dialog'

const fileErrors: Record<DocumentErrorCode, () => string> = {
  invalid: m.home_file_invalid,
  'newer-version': m.home_file_newer,
  'too-large': m.home_file_too_large,
}

export function AppActionsProvider({ children }: { children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)
  const [isSizeOpen, setIsSizeOpen] = useState(false)
  const [backup, setBackup] = useState<BackupFile | null>(null)
  const { create, createBlank } = useCreateLabel()

  /** A label is added and opened, a backup is imported after a confirmation. */
  const openFile = async (file: File) => {
    const parsed =
      file.size > MAX_FILE_LENGTH
        ? ({ kind: 'error', code: 'too-large' } as const)
        : await file
            .text()
            .then(parseMetkaFile, () => ({ kind: 'error', code: 'invalid' }) as const)
    if (parsed.kind === 'error') toast.error(fileErrors[parsed.code]())
    else if (parsed.kind === 'backup') setBackup(parsed.file)
    else create(parsed.file.name, parsed.file.document)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return
      if (event.altKey || event.shiftKey) return
      event.preventDefault()
      setIsPaletteOpen((isOpen) => !isOpen)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const actions: AppActions = {
    openPalette: () => setIsPaletteOpen(true),
    pickFile: () => input.current?.click(),
    openSizeDialog: () => setIsSizeOpen(true),
  }

  return (
    <AppActionsContext value={actions}>
      {children}
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void openFile(file)
          // So that picking the same file again is a change.
          event.target.value = ''
        }}
      />
      <CommandPalette open={isPaletteOpen} onOpenChange={setIsPaletteOpen} />
      <LabelSizeDialog
        open={isSizeOpen}
        onOpenChange={setIsSizeOpen}
        mode="create"
        onSubmit={createBlank}
      />
      <ImportDialog backup={backup} onClose={() => setBackup(null)} />
      <DropZone onDrop={openFile} />
    </AppActionsContext>
  )
}

/** Accepts files anywhere on the page. Without it the browser would leave the app to show them. */
function DropZone({ onDrop }: { onDrop: (file: File) => Promise<void> }) {
  const [isDragging, setIsDragging] = useState(false)
  // Latest callback, so that the listeners are added only once.
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  })

  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setIsDragging(true)
    }
    const onDragLeave = (event: DragEvent) => {
      // Without a related target the pointer has left the window, not just an element.
      if (event.relatedTarget === null) setIsDragging(false)
    }
    const onDropFile = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setIsDragging(false)
      const files = event.dataTransfer?.files
      const file = files?.[0]
      if (files && files.length > 1) toast.error(m.home_file_one())
      else if (file) void drop.current(file)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDropFile)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDropFile)
    }
  }, [])

  if (!isDragging) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85 p-4">
      <div className="flex size-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-ring text-lg font-medium">
        <FileJsonIcon className="size-8" strokeWidth={1.5} />
        {m.home_drop()}
      </div>
    </div>
  )
}
