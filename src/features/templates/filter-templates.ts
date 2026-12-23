import type { LoadedRoll } from '@/features/label-size/printer-roll'
import {
  getCategoryName,
  getTemplatesForRoll,
  type LabelTemplate,
  labelTemplates,
  type TemplateCategory,
} from '@/lib/label/templates'
import { matchesSearch } from '@/lib/text'

export interface TemplateFilter {
  category?: TemplateCategory
  /** Finds names and categories. */
  search?: string
  /** What may be in the printer; a template has to fit one of them. */
  rolls?: readonly LoadedRoll[]
}

export function filterTemplates({ category, search = '', rolls }: TemplateFilter): LabelTemplate[] {
  const fitting = rolls && new Set(rolls.flatMap((roll) => getTemplatesForRoll(roll)))
  return labelTemplates.filter(
    (template) =>
      (category === undefined || template.category === category) &&
      (!fitting || fitting.has(template)) &&
      matchesSearch(`${template.name()} ${getCategoryName(template.category)}`, search.trim()),
  )
}
