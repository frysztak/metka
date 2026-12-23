import { Link } from '@tanstack/react-router'
import { SlidersVerticalIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { m } from '@/paraglide/messages'

/** Screen title. On phones it also carries the link to Settings, which has no tab there. */
export function PageHeader({ title }: { title: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between md:min-h-0">
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
      <Link
        to="/settings"
        aria-label={m.nav_settings()}
        className={buttonVariants({
          variant: 'outline',
          className: 'size-11 rounded-lg aria-[current=page]:hidden md:hidden',
        })}
      >
        <SlidersVerticalIcon className="size-5" strokeWidth={1.75} />
      </Link>
    </div>
  )
}
