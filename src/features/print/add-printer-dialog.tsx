import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { AddPrinterPanel } from './add-printer-panel'
import type { SavedPrinter } from './connections'
import { useInitialFocus } from './initial-focus'
import { TaskLine } from './task-line'
import { touchTargets } from './touch'

export function AddPrinterDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded?: (printer: SavedPrinter) => void
}) {
  const { open, onOpenChange, onAdded } = props
  const focus = useInitialFocus()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...focus}
        showCloseButton={false}
        className={cn(
          touchTargets,
          'flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-140',
        )}
      >
        <header className="flex items-start gap-3 px-5 pt-5 sm:px-6">
          <div className="flex flex-1 flex-col gap-1">
            <DialogTitle className="text-lg leading-snug font-semibold">
              {m.printers_add_title()}
            </DialogTitle>
            <DialogDescription>{m.printers_add_body()}</DialogDescription>
          </div>
          <DialogClose
            render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" />}
            aria-label={m.print_close()}
          >
            <XIcon strokeWidth={1.75} />
          </DialogClose>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5 sm:px-6">
          <TaskLine />
          <AddPrinterPanel
            headingLevel={3}
            onAdded={(printer) => {
              onOpenChange(false)
              onAdded?.(printer)
            }}
          />
        </div>
        <footer className="flex justify-end border-t px-5 py-4 sm:px-6">
          <DialogClose render={<Button variant="outline" className="px-3.5 max-md:h-11" />}>
            {m.print_cancel()}
          </DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
