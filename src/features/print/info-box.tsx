import { InfoIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Hint or problem inside a form. Problems are announced to screen readers. */
export function InfoBox(props: {
  id?: string
  isError?: boolean
  isWarning?: boolean
  children: ReactNode
}) {
  const { id, isError = false, isWarning = false, children } = props
  const Icon = isError || isWarning ? TriangleAlertIcon : InfoIcon
  return (
    <div
      id={id}
      role={isError ? 'alert' : undefined}
      className={cn(
        'flex gap-2.5 rounded-lg px-3.5 py-3 text-[13px] leading-normal',
        isError
          ? 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200'
          : isWarning
            ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
            : 'bg-muted text-subtle-foreground',
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  )
}
