import { createFileRoute } from '@tanstack/react-router'
import { parseHomeSearch } from '@/features/home/folder-filter'
import { HomePage } from '@/features/home/home-page'

export const Route = createFileRoute('/_app/')({
  validateSearch: parseHomeSearch,
  component: HomePage,
})
