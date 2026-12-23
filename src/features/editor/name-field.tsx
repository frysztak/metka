import { useMutation } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LIMITS } from '@/lib/label'
import { queryClient, trpc } from '@/lib/trpc'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

/** The name is not part of the document, so it is saved on its own and not undone. */
export function useRename(id: string) {
  return useMutation(
    trpc.labels.rename.mutationOptions({
      onSuccess: ({ name }) => {
        queryClient.setQueryData(
          trpc.labels.get.queryKey({ id }),
          (label) => label && { ...label, name },
        )
        void queryClient.invalidateQueries(trpc.labels.list.pathFilter())
      },
      onError: () => toast.error(m.editor_rename_failed()),
    }),
  )
}

interface NameFieldProps {
  id: string
  name: string
  /** Renaming needs the server. */
  disabled: boolean
}

/** The name in the breadcrumb; click it to change it. */
export function NameField({ id, name, disabled }: NameFieldProps) {
  const [isEditing, setEditing] = useState(false)
  const rename = useRename(id)
  const isReturning = useRef(false)
  const returnFocus = useCallback((button: HTMLButtonElement | null) => {
    if (button && isReturning.current) button.focus()
    isReturning.current = false
  }, [])
  // What was typed, until the server has answered.
  const shown = rename.isPending ? rename.variables.name : name
  if (!isEditing) {
    return (
      <Button
        ref={returnFocus}
        variant="ghost"
        size="sm"
        aria-current="page"
        aria-label={m.editor_rename({ name: shown })}
        title={m.editor_rename_hint()}
        disabled={disabled}
        onClick={() => setEditing(true)}
        className="-mx-1.5 min-w-0 shrink px-1.5 disabled:opacity-100"
      >
        <span className="truncate">{shown}</span>
      </Button>
    )
  }
  return (
    <NameInput
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- replaces the button the user clicked
      autoFocus
      name={shown}
      onDone={(value, isByKey) => {
        // Left with Tab or a click, the focus is where the user wants it.
        isReturning.current = isByKey
        setEditing(false)
        if (value) rename.mutate({ id, name: value })
      }}
      className="h-8 w-56"
    />
  )
}

/** `onDone` gets the new name, or `null` if it has not changed, and whether a key ended it. */
export function NameInput(props: {
  id?: string
  name: string
  disabled?: boolean
  autoFocus?: boolean
  onDone: (name: string | null, isByKey: boolean) => void
  className?: string
}) {
  const isCancelled = useRef(false)
  const isByKey = useRef(false)
  return (
    <input
      id={props.id}
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- replaces the text the user clicked
      autoFocus={props.autoFocus}
      disabled={props.disabled}
      aria-label={m.editor_label_name()}
      defaultValue={props.name}
      maxLength={LIMITS.nameLength}
      onFocus={(event) => event.target.select()}
      onBlur={(event) => {
        const name = event.target.value.trim()
        const isChanged = !isCancelled.current && name !== '' && name !== props.name
        if (!isChanged) event.target.value = props.name
        isCancelled.current = false
        props.onDone(isChanged ? name : null, isByKey.current)
        isByKey.current = false
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          isCancelled.current = true
        }
        if (event.key !== 'Escape' && event.key !== 'Enter') return
        // Or Enter would press the button that takes the place of the field.
        event.preventDefault()
        isByKey.current = true
        event.currentTarget.blur()
      }}
      className={cn(
        'min-w-0 rounded-sm border bg-background px-2 text-base font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 lg:text-sm',
        props.className,
      )}
    />
  )
}
