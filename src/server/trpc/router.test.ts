import { describe, expect, test } from 'bun:test'
import { createDocument, createElement, type LabelDocument } from '@/lib/label'
import { defaultSettings } from '@/lib/settings'
import { openDatabase } from '@/server/db/client'
import { migrations } from '@/server/db/migrations.gen'
import { createCallerFactory } from './init'
import { appRouter } from './router'

const createCaller = createCallerFactory(appRouter)
const setup = () => {
  const { db, sqlite } = openDatabase(':memory:')
  return { caller: createCaller({ db }), sqlite }
}
const makeDocument = (content = 'Rice', width = 50): LabelDocument =>
  createDocument({ shape: 'rect', width, height: 30 }, [createElement('text', { content })])

test('health reports the migrated database', async () => {
  const { caller } = setup()
  await expect(await caller.health()).toMatchObject({ status: 'ok', migrations: migrations.length })
})

describe('labels', () => {
  test('a fresh database is empty', async () => {
    const { caller } = setup()
    await expect(await caller.labels.list()).toEqual([])
    await expect(await caller.folders.list()).toEqual({
      folders: [],
      totalCount: 0,
      unfiledCount: 0,
    })
  })

  test('create, get, save, rename, print, delete', async () => {
    const { caller } = setup()
    const document = makeDocument()
    const label = await caller.labels.create({ name: '  Jar ', document })
    await expect(label).toMatchObject({
      name: 'Jar',
      revision: 1,
      shape: 'rect',
      width: 50,
      height: 30,
    })
    await expect(label).not.toHaveProperty('document')
    await expect((await caller.labels.get({ id: label.id })).document).toEqual(document)

    const changed = makeDocument('Beans', 60)
    const result = await caller.labels.updateDocument({
      id: label.id,
      baseRevision: 1,
      document: changed,
    })
    await expect(result).toMatchObject({ status: 'saved', label: { revision: 2, width: 60 } })
    await expect(await caller.labels.rename({ id: label.id, name: 'Tin' })).toMatchObject({
      revision: 2,
    })
    const printed = await caller.labels.markPrinted({ id: label.id })
    await expect(printed.lastPrintedAt).toBeGreaterThan(0)
    await caller.labels.delete({ id: label.id })
    await expect(await caller.labels.list()).toEqual([])
  })

  test('a stale save is refused and returns the current state', async () => {
    const { caller } = setup()
    const { id } = await caller.labels.create({ name: 'Jar', document: makeDocument() })
    const theirs = makeDocument('Theirs')
    await caller.labels.updateDocument({ id, baseRevision: 1, document: theirs })
    const mine = { id, baseRevision: 1, document: makeDocument('Mine') }
    await expect(await caller.labels.updateDocument(mine)).toMatchObject({
      status: 'conflict',
      current: { revision: 2, document: theirs },
    })
    await expect((await caller.labels.get({ id })).document).toEqual(theirs)
  })

  test('list filters, searches and sorts', async () => {
    const { caller, sqlite } = setup()
    const folder = await caller.folders.create({ name: 'Kitchen' })
    const document = makeDocument()
    const names = ['Żurek', 'ananas', 'Label 10', 'Label 9']
    for (const [index, name] of names.entries()) {
      // oxlint-disable-next-line no-await-in-loop -- in this order
      const { id } = await caller.labels.create({
        name,
        document,
        folderId: index < 2 ? folder.id : null,
      })
      sqlite.run('UPDATE labels SET updated_at = ? WHERE id = ?', [index, id])
    }
    const list = async (input: Parameters<typeof caller.labels.list>[0]) =>
      (await caller.labels.list(input)).map((label) => label.name)
    await expect(await list({})).toEqual(names.toReversed())
    await expect(await list({ sort: 'name' })).toEqual(['ananas', 'Label 9', 'Label 10', 'Żurek'])
    await expect(await list({ folderId: folder.id })).toEqual(['ananas', 'Żurek'])
    await expect(await list({ folderId: null })).toEqual(['Label 9', 'Label 10'])
    await expect(await list({ search: 'ZUR' })).toEqual(['Żurek'])
    await expect(await list({ limit: 1 })).toEqual(['Label 9'])
  })

  test('duplicates get a free name', async () => {
    const { caller } = setup()
    const { id } = await caller.labels.create({ name: 'Jar', document: makeDocument() })
    const second = await caller.labels.duplicate({ id })
    const third = await caller.labels.duplicate({ id: second.id })
    await expect([second.name, third.name]).toEqual(['Jar (2)', 'Jar (3)'])
    const [original, copy] = [
      await caller.labels.get({ id }),
      await caller.labels.get({ id: third.id }),
    ]
    await expect(copy.document).toEqual(original.document)
  })

  test('unknown ids and invalid input', async () => {
    const { caller } = setup()
    const document = makeDocument()
    const notFound = { code: 'NOT_FOUND' }
    const badRequest = { code: 'BAD_REQUEST' }
    await expect(caller.labels.get({ id: 'x' })).rejects.toMatchObject(notFound)
    await expect(caller.labels.rename({ id: 'x', name: 'A' })).rejects.toMatchObject(notFound)
    await expect(caller.labels.delete({ id: 'x' })).rejects.toMatchObject(notFound)
    await expect(caller.labels.duplicate({ id: 'x' })).rejects.toMatchObject(notFound)
    await expect(
      caller.labels.updateDocument({ id: 'x', baseRevision: 1, document }),
    ).rejects.toMatchObject(notFound)
    await expect(
      caller.labels.create({ name: 'A', document, folderId: 'x' }),
    ).rejects.toMatchObject(notFound)
    await expect(caller.labels.create({ name: ' ', document })).rejects.toMatchObject(badRequest)
    const broken = { ...document, label: { ...document.label, width: -1 } }
    await expect(caller.labels.create({ name: 'A', document: broken })).rejects.toMatchObject(
      badRequest,
    )
  })
})

test('deleting a folder keeps its labels', async () => {
  const { caller } = setup()
  const folder = await caller.folders.create({ name: 'Kitchen' })
  const { id } = await caller.labels.create({
    name: 'Jar',
    document: makeDocument(),
    folderId: folder.id,
  })
  await expect(await caller.folders.list()).toMatchObject({
    folders: [{ name: 'Kitchen', labelCount: 1 }],
    totalCount: 1,
    unfiledCount: 0,
  })
  await caller.folders.rename({ id: folder.id, name: 'Pantry' })
  await caller.folders.delete({ id: folder.id })
  await expect(await caller.labels.get({ id })).toMatchObject({ folderId: null })
  await expect(await caller.folders.list()).toEqual({ folders: [], totalCount: 1, unfiledCount: 1 })
  await expect(caller.folders.delete({ id: folder.id })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  })
})

test('folder names are unique, whatever their case and diacritics', async () => {
  const { caller } = setup()
  const conflict = { code: 'CONFLICT' }
  const { id } = await caller.folders.create({ name: 'Łazienka' })
  await caller.folders.create({ name: 'Kitchen' })
  await expect(caller.folders.create({ name: ' lazienka ' })).rejects.toMatchObject(conflict)
  await expect(caller.folders.rename({ id, name: 'KITCHEN' })).rejects.toMatchObject(conflict)
  await expect(await caller.folders.rename({ id, name: 'ŁAZIENKA' })).toMatchObject({
    name: 'ŁAZIENKA',
  })
  await expect((await caller.folders.list()).folders).toHaveLength(2)
})

test('sizes', async () => {
  const { caller } = setup()
  const { label } = createDocument({ shape: 'rect', width: 62, height: 29 })
  const size = await caller.sizes.create({ label })
  await expect(size).toMatchObject({ name: null, label })
  await caller.sizes.update({ id: size.id, name: 'Shelf', label: { ...label, width: 60 } })
  await expect(await caller.sizes.list()).toMatchObject([{ name: 'Shelf', label: { width: 60 } }])
  await caller.sizes.delete({ id: size.id })
  await expect(await caller.sizes.list()).toEqual([])
})

describe('printers', () => {
  const m220 = {
    driverId: 'phomemo-m220',
    transport: 'bluetooth',
    name: 'Phomemo M220',
    deviceName: 'M220',
  } as const

  test('the supplied roll is only for a new printer', async () => {
    const { caller } = setup()
    const roll = { shape: 'rect', width: 40, height: 30, mediaType: 'gap' } as const
    const { id } = await caller.printers.upsert({ ...m220, bluetoothId: 'a', roll })
    await expect((await caller.printers.list())[0]?.roll).toEqual(roll)
    await caller.printers.updateSettings({ id, roll: { ...roll, width: 50 } })
    const again = await caller.printers.upsert({ ...m220, bluetoothId: 'a', roll })
    await expect(again.roll).toEqual({ ...roll, width: 50 })
  })

  test('recognises a printer again and keeps its settings', async () => {
    const { caller } = setup()
    const first = await caller.printers.upsert({ ...m220, bluetoothId: 'chrome' })
    await expect(first).toMatchObject({
      isDefault: true,
      density: null,
      roll: null,
      driverConfig: null,
    })
    const roll = { shape: 'rect', width: 50, height: 30, mediaType: 'gap' } as const
    await caller.printers.updateSettings({ id: first.id, density: 6, roll })
    await caller.printers.updateSettings({ id: first.id, speed: 'slow' })
    await caller.printers.rename({ id: first.id, name: 'Kitchen' })
    // Same device in another browser.
    const again = await caller.printers.upsert({ ...m220, bluetoothId: 'edge' })
    await expect(again).toMatchObject({
      id: first.id,
      name: 'Kitchen',
      density: 6,
      speed: 'slow',
      roll,
      bluetoothIds: ['edge', 'chrome'],
    })
    const other = await caller.printers.upsert({ ...m220, bluetoothId: 'b', separate: true })
    await expect(other).toMatchObject({ isDefault: false })
    await expect(await caller.printers.upsert({ ...m220, bluetoothId: 'b' })).toMatchObject({
      id: other.id,
    })
  })

  test('there is one system printer, whatever it is called by now', async () => {
    const { caller } = setup()
    const system = { driverId: null, transport: 'system', name: 'System printer' } as const
    await caller.printers.upsert({ ...m220, name: 'System printer', bluetoothId: 'a' })
    const first = await caller.printers.upsert(system)
    expect(first.name).not.toBe('System printer')
    expect((await caller.printers.upsert(system)).id).toBe(first.id)
    await caller.printers.rename({ id: first.id, name: 'Office' })
    const again = await caller.printers.upsert({ ...system, name: 'Drukarka systemowa' })
    expect(again).toMatchObject({ id: first.id, name: 'Office' })
    expect(await caller.printers.list()).toHaveLength(2)
  })

  test('USB printers are told apart by serial number', async () => {
    const { caller } = setup()
    const usb = { ...m220, transport: 'usb', usbVendorId: 1, usbProductId: 2 } as const
    const a = await caller.printers.upsert({ ...usb, usbSerialNumber: 'A' })
    const b = await caller.printers.upsert({ ...usb, usbSerialNumber: 'B' })
    const c = await caller.printers.upsert({ ...usb, usbSerialNumber: 'A' })
    await expect(b.id).not.toBe(a.id)
    await expect(c.id).toBe(a.id)
  })

  test('remembers a corrected model and the position of the roll', async () => {
    const { caller } = setup()
    const { id } = await caller.printers.upsert({ ...m220, bluetoothId: 'a' })
    await caller.printers.updateSettings({
      id,
      headAlignment: 'right',
      offsetXMm: -1.5,
      offsetYMm: 0.6,
    })
    const tuning = {
      finishInterrupted: false,
      ignoreStatus: true,
      bleChunkSize: 64,
      bleChunkDelayMs: 40,
      copyDelayMs: 0,
    }
    expect(await caller.printers.updateSettings({ id, ...tuning })).toMatchObject(tuning)
    for (const wrong of [
      { bleChunkSize: 0 },
      { bleChunkDelayMs: 501 },
      { copyDelayMs: -1 },
      // What createGenericEscPosDriver would refuse.
      { driverConfig: { headWidthDots: 7 } },
      { driverConfig: { headWidthDots: 4097 } },
      { driverConfig: { dpi: 99 } },
    ])
      await expect(caller.printers.updateSettings({ id, ...wrong })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
    const changed = await caller.printers.updateSettings({ id, driverId: 'phomemo-m110' })
    await expect(changed).toMatchObject({
      driverId: 'phomemo-m110',
      headAlignment: 'right',
      offsetXMm: -1.5,
      offsetYMm: 0.6,
      bluetoothIds: ['a'],
    })
  })

  test('names stay distinct and follow the model until the user types one', async () => {
    const { caller } = setup()
    const add = (bluetoothId: string) =>
      caller.printers.upsert({ ...m220, bluetoothId, separate: true })
    const [first, second, third] = [await add('a'), await add('b'), await add('c')]
    expect([first.name, second.name, third.name]).toEqual([
      'Phomemo M220',
      'Phomemo M220 2',
      'Phomemo M220 3',
    ])
    const change = (id: string, driverId: string, modelName: string) =>
      caller.printers.updateSettings({ id, driverId, modelName })
    expect(await change(second.id, 'phomemo-d30', 'Phomemo D30')).toMatchObject({
      name: 'Phomemo D30',
    })
    expect(await change(third.id, 'phomemo-m220', 'Phomemo M220')).toMatchObject({
      name: 'Phomemo M220 2',
    })
    await caller.printers.rename({ id: first.id, name: 'Kitchen' })
    expect(await change(first.id, 'phomemo-d30', 'Phomemo D30')).toMatchObject({ name: 'Kitchen' })
  })

  test('there is only one virtual printer', async () => {
    const { caller } = setup()
    const input = { driverId: 'virtual', transport: 'virtual', name: 'Virtual printer' } as const
    const first = await caller.printers.upsert(input)
    await caller.printers.rename({ id: first.id, name: 'Test' })
    await expect(await caller.printers.upsert(input)).toMatchObject({ id: first.id, name: 'Test' })
  })

  test('there is always exactly one default', async () => {
    const { caller } = setup()
    const a = await caller.printers.upsert({ ...m220, bluetoothId: 'a' })
    const b = await caller.printers.upsert({ ...m220, bluetoothId: 'b', separate: true })
    const defaults = async () =>
      (await caller.printers.list()).filter((p) => p.isDefault).map((p) => p.id)
    await caller.printers.setDefault({ id: b.id })
    await expect(await defaults()).toEqual([b.id])
    await expect(caller.printers.setDefault({ id: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    await expect(await defaults()).toEqual([b.id])
    await caller.printers.delete({ id: b.id })
    await expect(await defaults()).toEqual([a.id])
  })
})

test('settings have defaults and ignore invalid stored values', async () => {
  const { caller, sqlite } = setup()
  await expect(await caller.settings.get()).toEqual(defaultSettings)
  await expect(await caller.settings.update({ units: 'in' })).toEqual({
    ...defaultSettings,
    units: 'in',
  })
  sqlite.run(`INSERT INTO settings VALUES ('warnOnRollMismatch', 'nonsense', 0), ('old', '1', 0)`)
  await expect(await caller.settings.get()).toEqual({ ...defaultSettings, units: 'in' })
})
