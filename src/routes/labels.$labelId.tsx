import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/labels/$labelId')({ component: EditorPage })

/** Full-screen label editor. Placeholder. */
function EditorPage() {
  return null
}
