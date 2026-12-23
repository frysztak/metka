import { createFileRoute } from '@tanstack/react-router'
import { TemplatesPage } from '@/features/templates/templates-page'
import { templateCategories, type TemplateCategory } from '@/lib/label/templates'

export const Route = createFileRoute('/_app/templates')({
  validateSearch: (search: Record<string, unknown>): { category?: TemplateCategory } => {
    const category = templateCategories.find((value) => value === search.category)
    return category ? { category } : {}
  },
  component: TemplatesPage,
})
