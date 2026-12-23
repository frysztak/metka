import { Link } from '@tanstack/react-router'
import { ChevronLeftIcon, SlidersVerticalIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

interface PageHeaderProps {
  title: string
  /** Shorter title for phones. */
  mobileTitle?: string
  /** Phones only: link to Settings, which has no tab there, or a way back to Home. */
  mobileLink?: 'settings' | 'back'
  /** Next to the title. */
  children?: ReactNode
}

/** Screen title. */
export function PageHeader({ title, mobileTitle, mobileLink, children }: PageHeaderProps) {
  const isBack = mobileLink === 'back'
  return (
    <div
      className={cn(
        'flex items-center gap-2 max-md:min-h-11',
        isBack && 'max-md:-mx-2 max-md:-mt-3 max-md:gap-1',
      )}
    >
      {isBack && (
        <Link
          to="/"
          aria-label={m.shell_back()}
          className={buttonVariants({
            variant: 'ghost',
            className: 'size-11 rounded-lg md:hidden',
          })}
        >
          <ChevronLeftIcon className="size-5" strokeWidth={1.75} />
        </Link>
      )}
      <h1
        id="page-title"
        tabIndex={-1}
        className={cn(
          'min-w-0 truncate text-2xl leading-8 font-semibold tracking-[-0.02em] outline-none',
          isBack && 'max-md:text-[17px] max-md:tracking-normal',
        )}
      >
        {mobileTitle ? (
          <>
            <span className="md:hidden">{mobileTitle}</span>
            <span className="max-md:hidden">{title}</span>
          </>
        ) : (
          title
        )}
      </h1>
      {children}
      {mobileLink === 'settings' && (
        <Link
          to="/settings"
          aria-label={m.nav_settings()}
          className={buttonVariants({
            variant: 'outline',
            className: 'ml-auto size-11 rounded-lg shadow-none md:hidden',
          })}
        >
          <SlidersVerticalIcon className="size-5" strokeWidth={1.75} />
        </Link>
      )}
    </div>
  )
}

/** After the focused element has disappeared, e.g. a deleted card. */
export function focusPageTitle() {
  document.querySelector<HTMLElement>('#page-title')?.focus()
}
