import { expect, test } from 'bun:test'
import { createDocument, type LabelDocument } from '@/lib/label'
import { LabelCopier } from './save-as-new'

const version = () => createDocument({ shape: 'rect', width: 50, height: 30 }, [])

/** An editor whose document changes while the server is busy, and what the server got. */
function setUp(changes: LabelDocument[], failures = 0) {
  let document = version()
  let failuresLeft = failures
  const calls: [string, LabelDocument][] = []
  const edit = () => {
    document = changes.shift() ?? document
  }
  const label = { ...version().label, id: 'new', name: 'Rice', folderId: null }
  const create = async (input: { document: LabelDocument }) => {
    calls.push(['create', input.document])
    edit()
    return { ...label, revision: 1 }
  }
  const update = async (input: { document: LabelDocument; baseRevision: number }) => {
    if (failuresLeft-- > 0) throw new Error('offline')
    calls.push([`update ${input.baseRevision}`, input.document])
    edit()
    return { status: 'saved', label: { revision: input.baseRevision + 1 } }
  }
  // Only what `saveAsNew` uses.
  const api = {
    labels: { create: { mutate: create }, updateDocument: { mutate: update } },
  } as unknown as ConstructorParameters<typeof LabelCopier>[0]
  return { api, calls, getDocument: () => document }
}

test('changes made while the new label is created are in it as well', async () => {
  const [first, second] = [version(), version()]
  const { api, calls, getDocument } = setUp([first, second])
  expect(await new LabelCopier(api).save('Rice', getDocument)).toBe('new')
  expect(calls.map(([name]) => name)).toEqual(['create', 'update 1', 'update 2'])
  expect(calls.at(-1)?.[1]).toBe(second)
})

test('a second attempt after a failure does not create a second label', async () => {
  const { api, calls, getDocument } = setUp([version()], 1)
  const copier = new LabelCopier(api)
  await expect(copier.save('Rice', getDocument)).rejects.toThrow('offline')
  await Bun.sleep(1)
  await copier.save('Rice', getDocument)
  expect(calls.map(([name]) => name)).toEqual(['create', 'update 1'])
})

test('asked several times at once, it creates one label', async () => {
  const { api, calls, getDocument } = setUp([])
  const copier = new LabelCopier(api)
  const ids = await Promise.all(Array.from({ length: 5 }, () => copier.save('Rice', getDocument)))
  expect(new Set(ids)).toEqual(new Set(['new']))
  // Clicked once more before the new label has opened.
  expect(await copier.save('Rice', getDocument)).toBe('new')
  expect(calls.map(([name]) => name)).toEqual(['create'])
})
