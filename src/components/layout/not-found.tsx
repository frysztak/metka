import { Link } from '@tanstack/react-router'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { PageMessage } from './page-message'

export function NotFound() {
  return (
    <PageMessage title={m.error_not_found_title()} body={m.error_not_found_body()}>
      <Link to="/" className={cn(buttonVariants({ variant: 'outline' }))}>
        {m.error_not_found_home()}
      </Link>
    </PageMessage>
  )
}
