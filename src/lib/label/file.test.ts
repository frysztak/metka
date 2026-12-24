import { describe, expect, test } from 'bun:test'
import {
  type BackupLabel,
  createDocument,
  createElement,
  createLabelFile,
  type DocumentErrorCode,
  LIMITS,
  openMetkaFile,
  type ParsedFile,
  SCHEMA_VERSION,
} from '.'
import { scanBackup } from './file-scanner'

const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
  createElement('text', { content: 'Tricky: "labels":[{\\"\\\\", ]}, żółw 🐢' }),
])
const open = (value: unknown) =>
  openMetkaFile(new Blob([typeof value === 'string' ? value : JSON.stringify(value)]))
const failed = (code: DocumentErrorCode): ParsedFile => ({ kind: 'error', code })

const makeLabel = (id: string): BackupLabel => ({
  id,
  name: `Label ${id}`,
  folderId: null,
  document,
  createdAt: 1,
  updatedAt: 2,
  lastPrintedAt: null,
})
/** As the first release wrote it. */
const makeBackup = (labels: unknown[]) => ({
  format: 'metka-backup',
  version: 1,
  exportedAt: 1000,
  folders: [{ id: 'f', name: '],"labels":[', createdAt: 1 }],
  labels,
  sizes: [],
  settings: { units: 'in', labels: [1, 2] },
})

async function readAll(parsed: ParsedFile) {
  if (parsed.kind !== 'backup') throw new Error(`Not a backup: ${JSON.stringify(parsed)}`)
  const labels: BackupLabel[] = []
  let invalid = 0
  for await (const batch of parsed.file.readLabels()) {
    labels.push(...batch.labels)
    invalid += batch.invalid
  }
  return { labels, invalid, count: parsed.file.labelCount }
}

describe('label files', () => {
  test('are read and validated', async () => {
    const file = createLabelFile('Jar', document)
    expect(await open(file)).toEqual({ kind: 'label', file })
    expect(await open(`\uFEFF${JSON.stringify(file, null, 2)}\n`)).toEqual({ kind: 'label', file })
    expect(await open({ ...file, version: 2 })).toEqual(failed('newer-version'))
    expect(
      await open({ ...file, document: { ...document, schemaVersion: SCHEMA_VERSION + 1 } }),
    ).toEqual(failed('newer-version'))
    const image = createElement('image', {
      src: `data:image/png;base64,${'A'.repeat(LIMITS.imageDataUrlLength - 22)}`,
    })
    const elements = [1, 2, 3, 4, 5].map((id) => ({ ...image, id: `${id}` }))
    expect(await open({ ...file, document: { ...document, elements } })).toEqual(
      failed('too-large'),
    )
  })

  test('other files are refused', async () => {
    const others = [
      '',
      '{',
      '{}',
      '[]',
      'null',
      '{"format":"other","version":1}',
      '{}{}',
      '\x89PNG',
    ]
    const results = await Promise.all(others.map(open))
    expect(results).toEqual(others.map(() => failed('invalid')))
  })
})

describe('backup files', () => {
  test('labels are found in any layout', async () => {
    const labels = [makeLabel('a'), makeLabel('b'), makeLabel('c')]
    const { labels: _, ...rest } = makeBackup([])
    const layouts = [
      JSON.stringify(makeBackup(labels)),
      JSON.stringify(makeBackup(labels), null, 2),
      JSON.stringify({ labels, ...rest }, null, '\t'),
      JSON.stringify({ ...rest, labels }),
    ]
    for (const layout of layouts) {
      // oxlint-disable-next-line no-await-in-loop
      const parsed = await open(layout)
      expect(parsed).toMatchObject({
        kind: 'backup',
        file: { exportedAt: 1000, folders: rest.folders, settings: rest.settings },
      })
      // oxlint-disable-next-line no-await-in-loop
      expect(await readAll(parsed)).toEqual({ labels, invalid: 0, count: 3 })
    }
    expect(await readAll(await open(makeBackup([])))).toEqual({ labels: [], invalid: 0, count: 0 })
  })

  test('it does not matter where the chunks of the file end', async () => {
    const text = JSON.stringify(makeBackup([makeLabel('a'), makeLabel('b')]), null, 1)
    const bytes = new TextEncoder().encode(text)
    const file = new Blob([bytes])
    const expected = (await scanBackup(file)).labels
    expect(expected).toHaveLength(2)
    for (const size of [1, 2, 3, 7, 64]) {
      const chunked = new Blob([bytes])
      chunked.stream = () =>
        new ReadableStream({
          start(controller) {
            for (let i = 0; i < bytes.length; i += size)
              controller.enqueue(bytes.slice(i, i + size))
            controller.close()
          },
        })
      // oxlint-disable-next-line no-await-in-loop
      expect((await scanBackup(chunked)).labels).toEqual(expected)
    }
  })

  test('broken entries do not spoil the others', async () => {
    const good = JSON.stringify(makeLabel('a'))
    const text = JSON.stringify(makeBackup(['LABELS'])).replace(
      '"LABELS"',
      `${good},{"id":1},{broken},"text",${good}`,
    )
    const { labels, invalid, count } = await readAll(await open(text))
    expect([labels.length, invalid, count]).toEqual([2, 3, 5])
  })

  test('damaged files are refused', async () => {
    const text = JSON.stringify(makeBackup([makeLabel('a')]))
    const damaged = [
      text.slice(0, -1),
      text.slice(0, text.length / 2),
      text.replace('"labels":[', '"labels":[,'),
      text.replace('],"sizes"', ',],"sizes"'),
      text.replace('"sizes":[]', '"labels":[]'),
      text.replace('"sizes":[]', '"sizes":{}'),
      `${text}x`,
    ]
    const results = await Promise.all(damaged.map(open))
    expect(results).toEqual(damaged.map(() => failed('invalid')))
    expect(await open({ ...makeBackup([]), version: 2 })).toEqual(failed('newer-version'))
  })

  test('times are limited to the present', async () => {
    const now = Date.now()
    const backup = makeBackup([{ ...makeLabel('a'), updatedAt: 9e15, lastPrintedAt: 9e15 }])
    const parsed = await open({ ...backup, exportedAt: 9e15 })
    if (parsed.kind !== 'backup') throw new Error('Not a backup')
    const { labels } = await readAll(parsed)
    const times = [parsed.file.exportedAt, labels[0]?.updatedAt, labels[0]?.lastPrintedAt]
    for (const time of times) {
      expect(time).toBeGreaterThanOrEqual(now)
      expect(time).toBeLessThanOrEqual(Date.now())
    }
    const wrong = [-1, 1.5, '1', null].map((createdAt) => ({ ...makeLabel('a'), createdAt }))
    expect(await readAll(await open(makeBackup(wrong)))).toMatchObject({ labels: [], invalid: 4 })
  })
})
