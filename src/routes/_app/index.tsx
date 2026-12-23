import { createFileRoute } from '@tanstack/react-router'
import { PageHeader } from '@/components/layout/page-header'
import { PageMessage } from '@/components/layout/page-message'
import { m } from '@/paraglide/messages'

export const Route = createFileRoute('/_app/')({ component: LabelsPage })

function LabelsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={m.nav_labels()} />
      <PageMessage title={m.home_empty_title()} body={m.home_empty_body()} />
    </div>
  )
}
