import { afterAll, describe, expect, test } from 'bun:test'
import { createTRPCClient, httpLink } from '@trpc/client'
import { createApp } from '../../server/app'
import { type BackupProgress, exportBackup, importBackup } from './backup'
import {
  type BackupFile,
  createDocument,
  createElement,
  LIMITS,
  type LabelDocument,
  migrateDocument,
  SCHEMA_VERSION,
  openMetkaFile,
} from './label'
import { openDatabase } from '@/server/db/client'
import { createTrpcHandler } from '@/server/trpc/handler'
import type { AppRouter } from '@/server/trpc/router'

const servers: ReturnType<typeof Bun.serve>[] = []
afterAll(() => Promise.all(servers.map((server) => server.stop(true))))

/** A server as in production, with the client that the app uses. */
function setup() {
  const { db, sqlite } = openDatabase(':memory:')
  const app = createApp({ assets: new Map(), api: createTrpcHandler(() => db) })
  const requests: { path: string; bytes: number }[] = []
  let failAt = Infinity
  const server = Bun.serve({
    port: 0,
    maxRequestBodySize: app.maxRequestBodySize,
    fetch(request) {
      const { pathname } = new URL(request.url)
      requests.push({
        path: pathname.replace('/api/trpc/', ''),
        bytes: Number(request.headers.get('content-length')),
      })
      if (requests.length === failAt) return new Response('Bad gateway', { status: 502 })
      return app.fetch(request)
    },
  })
  servers.push(server)
  const client = createTRPCClient<AppRouter>({
    links: [httpLink({ url: new URL('/api/trpc', server.url).href })],
  })
  const failAfter = (count: number) => (failAt = requests.length + count + 1)
  return { client, sqlite, requests, failAfter }
}

const makeDocument = (content = 'Rice'): LabelDocument =>
  createDocument({ shape: 'rect', width: 50, height: 30 }, [createElement('text', { content })])

async function open(file: Blob): Promise<BackupFile> {
  const parsed = await openMetkaFile(file)
  if (parsed.kind !== 'backup') throw new Error(`Not a backup: ${JSON.stringify(parsed)}`)
  return parsed.file
}

/** Two labels, one of them in a folder, a size and a setting. */
async function fill() {
  const source = setup()
  const { client } = source
  const folder = await client.folders.create.mutate({ name: 'Kitchen' })
  const label = await client.labels.create.mutate({
    name: 'Jar',
    document: makeDocument(),
    folderId: folder.id,
  })
  await client.labels.create.mutate({ name: 'Cable', document: makeDocument('HDMI') })
  await client.sizes.create.mutate({ label: makeDocument().label })
  await client.settings.update.mutate({ units: 'in' })
  const { file } = await exportBackup(client.backup)
  return { ...source, folder, label, file }
}

const read = async (file: Blob) => ({ ...JSON.parse(await file.text()), exportedAt: 0 })

const names = async ({ client }: Pick<ReturnType<typeof setup>, 'client'>) =>
  (await client.labels.list.query({ sort: 'name' })).map((label) => label.name)

describe('backup', () => {
  test('round trip into an empty database', async () => {
    const { client, file } = await fill()
    const target = setup().client
    expect(await importBackup(target.backup, await open(file))).toEqual({
      added: { labels: 2, folders: 1, sizes: 1 },
      unchanged: { labels: 0, folders: 0, sizes: 0 },
      invalidLabels: 0,
      settings: 1,
    })
    expect(await target.labels.list.query()).toEqual(await client.labels.list.query())
    const again = await exportBackup(target.backup)
    expect(await read(again.file)).toEqual(await read(file))
  })

  test('an empty database', async () => {
    const { file } = await exportBackup(setup().client.backup)
    expect(await importBackup(setup().client.backup, await open(file))).toMatchObject({
      added: { labels: 0, folders: 0, sizes: 0 },
      invalidLabels: 0,
    })
  })

  test('importing the file again changes nothing', async () => {
    const { client, file } = await fill()
    expect(await importBackup(client.backup, await open(file))).toMatchObject({
      added: { labels: 0, folders: 0, sizes: 0 },
      unchanged: { labels: 2, folders: 1, sizes: 1 },
      settings: 0,
    })
  })

  test('never overwrites; an edited label is added again only once', async () => {
    const source = await fill()
    const { client, file, label, folder } = source
    const edited = makeDocument('Edited')
    await client.labels.updateDocument.mutate({ id: label.id, baseRevision: 1, document: edited })
    await client.settings.update.mutate({ units: 'mm' })
    const added: number[] = []
    for (let i = 0; i < 3; i++) {
      // oxlint-disable-next-line no-await-in-loop
      added.push((await importBackup(client.backup, await open(file))).added.labels)
    }
    expect(added).toEqual([1, 0, 0])
    expect(await names(source)).toEqual(['Cable', 'Jar', 'Jar'])
    expect((await client.labels.get.query({ id: label.id })).document).toEqual(edited)
    expect(await client.settings.get.query()).toMatchObject({ units: 'mm' })
    const jars = await client.labels.list.query({ search: 'jar' })
    expect(jars.map((jar) => jar.folderId)).toEqual([folder.id, folder.id])
  })

  test('folders are matched by id, then by name', async () => {
    const source = setup().client
    const kitchen = await source.folders.create.mutate({ name: 'Kitchen' })
    const cellar = await source.folders.create.mutate({ name: 'Cellar' })
    const document = makeDocument()
    await source.labels.create.mutate({ name: 'A', document, folderId: kitchen.id })
    await source.labels.create.mutate({ name: 'B', document, folderId: cellar.id })
    const backup = await open((await exportBackup(source.backup)).file)

    const { client } = setup()
    const other = await client.folders.create.mutate({ name: 'KITCHEN' })
    expect(await importBackup(client.backup, backup)).toMatchObject({
      added: { folders: 1, labels: 2 },
      unchanged: { folders: 1 },
    })
    const folderOf = async (search: string) =>
      (await client.labels.list.query({ search }))[0]?.folderId
    expect(await folderOf('A')).toBe(other.id)
    expect(await folderOf('B')).toBe(cellar.id)

    // The renamed folder does not come back under its old name.
    await client.folders.rename.mutate({ id: cellar.id, name: 'Basement' })
    expect(await importBackup(client.backup, backup)).toMatchObject({ added: { folders: 0 } })
    expect((await client.folders.list.query()).folders.map((folder) => folder.name)).toEqual([
      'Basement',
      'KITCHEN',
    ])
  })

  test('unreadable labels are exported as they are and reported', async () => {
    const { client, sqlite, label } = await fill()
    const newer = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, future: true })
    sqlite.run('UPDATE labels SET document = ? WHERE id = ?', [newer, label.id])
    sqlite.run(`INSERT INTO labels SELECT 'torn', 'Torn', NULL, '{"schema', 1, shape, width, height,
      9e15, 9e15, NULL FROM labels WHERE id = '${label.id}'`)
    const { file, unreadableLabels } = await exportBackup(client.backup)
    expect(unreadableLabels).toBe(2)
    const content: { labels: { name: string; document: unknown }[] } = JSON.parse(await file.text())
    expect(content.labels.find(({ name }) => name === 'Jar')?.document).toEqual(JSON.parse(newer))
    expect(content.labels.find(({ name }) => name === 'Torn')?.document).toBe('{"schema')

    const target = setup()
    const summary = { added: { labels: 1 }, invalidLabels: 2 }
    expect(await importBackup(target.client.backup, await open(file))).toMatchObject(summary)
    expect(await names(target)).toEqual(['Cable'])
    // Also where the unreadable ones are.
    expect(await importBackup(client.backup, await open(file))).toMatchObject({
      added: { labels: 0 },
      invalidLabels: 2,
    })
  })

  test('labels created at the same moment are all exported', async () => {
    const { client, sqlite, requests } = setup()
    const { id } = await client.labels.create.mutate({ name: 'Jar', document: makeDocument() })
    sqlite.run(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
      INSERT INTO labels SELECT 'copy' || i, name, folder_id, document, 1, shape, width, height,
      created_at, updated_at, NULL FROM labels, n WHERE id = '${id}'`)
    const { file } = await exportBackup(client.backup)
    expect(requests.filter(({ path }) => path === 'backup.exportLabels')).toHaveLength(3)
    const target = setup()
    expect(await importBackup(target.client.backup, await open(file))).toMatchObject({
      added: { labels: 1201 },
    })
  })
})

describe('large backups', () => {
  /** Close to the largest label there can be. */
  const picture = `data:image/png;base64,${'A'.repeat(LIMITS.imageDataUrlLength - 24)}`
  const document = createDocument(
    { shape: 'rect', width: 50, height: 30 },
    [1, 2, 3].map(() => createElement('image', { src: picture })),
  )

  test('more than one request or the old limits could hold', async () => {
    const source = setup()
    const { id } = await source.client.labels.create.mutate({ name: 'Photo', document })
    const count = 25
    source.sqlite.run(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n
      WHERE i < ${count}) INSERT INTO labels SELECT 'copy' || i, name || i, folder_id, document, 1,
      shape, width, height, created_at + i, updated_at, NULL FROM labels, n WHERE id = '${id}'`)
    const { file } = await exportBackup(source.client.backup)
    expect(file.size).toBeGreaterThan(128 * 1024 * 1024)

    const target = setup()
    const backup = await open(file)
    expect(backup.labelCount).toBe(count)

    // The connection breaks in the middle.
    target.failAfter(5)
    const progress: BackupProgress[] = []
    const onProgress = (value: BackupProgress) => progress.push(value)
    const failure = importBackup(target.client.backup, backup, { onProgress })
    await expect(failure).rejects.toThrow()
    const partial = (await target.client.labels.list.query()).length
    expect(partial).toBeGreaterThan(0)
    expect(partial).toBeLessThan(count)
    expect(progress.at(-1)).toEqual({ done: partial, total: count })

    expect(await importBackup(target.client.backup, backup, { onProgress })).toMatchObject({
      added: { labels: count - partial },
      unchanged: { labels: partial },
      invalidLabels: 0,
    })
    expect(progress.at(-1)).toEqual({ done: count, total: count })
    expect(Math.max(...target.requests.map(({ bytes }) => bytes))).toBeLessThan(17_000_000)
    const stored = target.sqlite.query('SELECT DISTINCT document FROM labels').all()
    expect(stored).toEqual([{ document: JSON.stringify(migrateDocument(document)) }])
  }, 30_000)

  test('can be stopped', async () => {
    const { client, requests } = await fill()
    const { file } = await exportBackup(client.backup)
    const abort = new AbortController()
    abort.abort()
    const before = requests.length
    const { signal } = abort
    await expect(importBackup(client.backup, await open(file), { signal })).rejects.toThrow()
    expect(requests.length).toBe(before)
  })
})
