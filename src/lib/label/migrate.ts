import { type LabelDocument, labelDocumentSchema, LIMITS, SCHEMA_VERSION } from './schema'

export type DocumentErrorCode = 'invalid' | 'too-large' | 'newer-version'

export class DocumentError extends Error {
  constructor(
    readonly code: DocumentErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'DocumentError'
  }
}

/** `migrations[n]` turns a document of schema version n into version n + 1. */
const migrations: Record<number, (document: Record<string, unknown>) => Record<string, unknown>> = {
  1: (document) => ({ ...document, border: null }),
  2: (document) => ({
    ...document,
    elements: Array.isArray(document.elements)
      ? document.elements.map((element: unknown) =>
          isRecord(element) ? { ...element, groupId: null } : element,
        )
      : document.elements,
  }),
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Upgrades a stored or imported document to the current schema version and validates it. The only way
 * untrusted data becomes a `LabelDocument`. Unknown properties are dropped.
 * @throws {DocumentError}
 */
export function migrateDocument(input: unknown): LabelDocument {
  if (!isRecord(input)) throw new DocumentError('invalid', 'Not a label document')
  let version = input.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new DocumentError('invalid', 'Missing schema version')
  }
  if (version > SCHEMA_VERSION) {
    throw new DocumentError('newer-version', `Schema version ${version} is newer than this app`)
  }
  let document = input
  for (; version < SCHEMA_VERSION; version++) {
    const migrate = migrations[version]
    if (!migrate) throw new DocumentError('invalid', `Unsupported schema version ${version}`)
    document = { ...migrate(document), schemaVersion: version + 1 }
  }
  const result = labelDocumentSchema.safeParse(document)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new DocumentError('invalid', `${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}`)
  }
  return result.data
}

/** @throws {DocumentError} */
export function parseDocumentJson(json: string): LabelDocument {
  if (json.length > LIMITS.documentLength) {
    throw new DocumentError('too-large', 'Document is too large')
  }
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new DocumentError('invalid', 'Not valid JSON')
  }
  return migrateDocument(value)
}
