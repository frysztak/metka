import { Loader2Icon } from 'lucide-react'

/** Spinner for a button whose text already says what is happening. */
export function BusyIcon() {
  return <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
}
