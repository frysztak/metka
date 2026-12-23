import { z } from 'zod'
import { DocumentError, type LabelDocument, LIMITS, migrateDocument } from '@/lib/label'

export const idSchema = z.string().min(1).max(64)
export const byId = z.object({ id: idSchema })

/** Any version of a label document; upgraded and validated. */
export const documentInput = z.custom<LabelDocument>().transform((value, context) => {
  try {
    const document = migrateDocument(value)
    if (JSON.stringify(document).length <= LIMITS.documentLength) return document
    context.addIssue({ code: 'custom', message: 'too-large' })
  } catch (error) {
    if (!(error instanceof DocumentError)) throw error
    context.addIssue({ code: 'custom', message: `${error.code}: ${error.message}` })
  }
  return z.NEVER
})
