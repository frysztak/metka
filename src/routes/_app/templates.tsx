import { createFileRoute } from '@tanstack/react-router'
import { PageHeader } from '@/components/layout/page-header'
import { PageMessage } from '@/components/layout/page-message'
import { m } from '@/paraglide/messages'

export const Route = createFileRoute('/_app/templates')({ component: TemplatesPage })

function TemplatesPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={m.nav_templates()} />
      <PageMessage title={m.placeholder_body()} />
    </div>
  )
}
