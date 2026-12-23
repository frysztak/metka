import { XIcon } from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

interface DialogFrameProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** Small print next to the title. */
  note?: string
  className?: string
  footer?: ReactNode
  /** Default: the first control, which is the close button. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

/** Large dialog with a fixed header and scrolling content. */
export function DialogFrame(props: DialogFrameProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        showCloseButton={false}
        initialFocus={props.initialFocus}
        className={cn(
          'flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0',
          props.className,
        )}
      >
        <header className="flex h-16 shrink-0 items-center gap-3 border-b pr-4 pl-6">
          <DialogTitle className="flex-1 text-[17px] font-semibold">{props.title}</DialogTitle>
          {props.note && <span className="text-xs text-muted-foreground">{props.note}</span>}
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={m.editor_close()}
                className="text-muted-foreground max-lg:size-11 pointer-coarse:size-11"
              >
                <XIcon strokeWidth={1.75} />
              </Button>
            }
          />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{props.children}</div>
        {props.footer && (
          <footer className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t px-6 py-4 max-lg:*:min-h-11 pointer-coarse:*:min-h-11">
            {props.footer}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  )
}
