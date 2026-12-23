import { createFileRoute } from '@tanstack/react-router'
import { EditorPage } from '@/features/editor/editor-page'

export const Route = createFileRoute('/labels/$labelId')({ component: LabelRoute })

/** Full-screen label editor. */
function LabelRoute() {
  const { labelId } = Route.useParams()
  return <EditorPage key={labelId} id={labelId} />
}
