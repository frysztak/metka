import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { LIMITS } from '@/lib/label'
import { m } from '@/paraglide/messages'
import { DialogCloseButton } from './close-button'
import { createRunOnce } from './run-once'

interface NameDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  fieldLabel: string
  submitLabel: string
  initialName?: string
  isPending: boolean
  /** Reason why the name cannot be used, if there is one. */
  validate?: (name: string) => string | undefined
  /**
   * Gets the trimmed name and settles when it is done. Close the dialog when it has been saved. Not
   * called again by a double click.
   */
  onSubmit: (name: string) => Promise<unknown>
}

/** Asks for the name of a label or a folder. */
export function NameDialog({ open, onOpenChange, title, ...form }: NameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
        </DialogHeader>
        <NameForm {...form} />
        <DialogCloseButton />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with every opening, so it starts with the current name. */
function NameForm(props: Omit<NameDialogProps, 'open' | 'onOpenChange' | 'title'>) {
  const { fieldLabel, submitLabel, initialName = '', isPending, validate, onSubmit } = props
  const [name, setName] = useState(initialName)
  const [submitOnce] = useState(createRunOnce)
  const trimmed = name.trim()
  const error = trimmed === initialName ? undefined : validate?.(trimmed)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (trimmed && !error && !isPending) void submitOnce(() => onSubmit(trimmed))
  }

  return (
    <form onSubmit={submit} className="contents">
      <Field data-invalid={error !== undefined}>
        <FieldLabel htmlFor="name-field">{fieldLabel}</FieldLabel>
        <Input
          id="name-field"
          className="pointer-coarse:h-11"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onFocus={(event) => event.target.select()}
          maxLength={LIMITS.nameLength}
          autoComplete="off"
          aria-invalid={error !== undefined}
          aria-describedby={error ? 'name-error' : undefined}
        />
        {error && <FieldError id="name-error">{error}</FieldError>}
      </Field>
      <DialogFooter className="pointer-coarse:*:min-h-11">
        <DialogClose render={<Button variant="outline" />}>{m.shell_cancel()}</DialogClose>
        <Button type="submit" disabled={!trimmed || error !== undefined || isPending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
