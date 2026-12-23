import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const tones = {
  neutral: 'bg-muted text-foreground',
  success: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400',
  warning: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400',
  danger: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400',
} as const

interface NoticeProps {
  tone: keyof typeof tones
  icon: LucideIcon
  title: ReactNode
  body?: ReactNode
  /** Ids for a dialog that uses the notice as its content. */
  titleId?: string
  bodyId?: string
  /** Progress bar, buttons and the like. */
  children?: ReactNode
}

/** Content of a print message: icon, title, explanation, and below them whatever the state needs. */
export function Notice({ tone, icon: Icon, title, body, titleId, bodyId, children }: NoticeProps) {
  return (
    <>
      <div className="flex gap-3">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg',
            tones[tone],
          )}
        >
          <Icon className="size-4.5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className={cn('flex min-w-0 flex-1 flex-col gap-1', !body && 'justify-center')}>
          <p id={titleId} className="text-[15px] leading-snug font-semibold">
            {title}
          </p>
          {body && (
            <div
              id={bodyId}
              className="text-[13px] leading-normal break-words text-muted-foreground"
            >
              {body}
            </div>
          )}
        </div>
      </div>
      {children}
    </>
  )
}

/** Compact variant with a round icon and an optional button on the right. */
export function CompactNotice(props: Omit<NoticeProps, 'titleId' | 'bodyId'>) {
  const { tone, icon: Icon, title, body, children } = props
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', tones[tone])}
      >
        <Icon className="size-4.5" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-semibold">{title}</p>
        {body && <p className="text-[13px] text-muted-foreground">{body}</p>}
      </div>
      {children}
    </div>
  )
}
