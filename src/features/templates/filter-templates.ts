import { getPossibleShapes, type LoadedRoll } from '@/features/label-size/printer-roll'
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
  /** Only templates that can be printed on it. */
  roll?: LoadedRoll
}

export function filterTemplates({ category, search = '', roll }: TemplateFilter): LabelTemplate[] {
  const fitting =
    roll &&
    new Set(getPossibleShapes(roll).flatMap((shape) => getTemplatesForRoll({ ...roll, shape })))
  return labelTemplates.filter(
    (template) =>
      (category === undefined || template.category === category) &&
      (!fitting || fitting.has(template)) &&
      matchesSearch(`${template.name()} ${getCategoryName(template.category)}`, search.trim()),
  )
}
