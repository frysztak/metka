import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { m } from '@/paraglide/messages'

/** Translated close button for the corner of a `DialogContent` with `showCloseButton={false}`. */
export function DialogCloseButton() {
  return (
    <DialogClose
      render={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.shell_close()}
          // The hit area is larger than the button on touch screens.
          className="absolute top-4 right-4 text-muted-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
        />
      }
    >
      <XIcon />
    </DialogClose>
  )
}
