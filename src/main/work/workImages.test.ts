import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { AgentPromptImageAttachment } from '@shared/types'
import type { WorkCreateInput } from '@shared/work'
import { createWorkStore } from './workStore'
import { WorkError } from './workStoreContract'

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'yira-work-images-'))
  const sourceDirectory = join(root, 'agent-images')
  const directory = join(root, 'work-images')
  mkdirSync(sourceDirectory, { recursive: true })
  const store = createWorkStore({
    databasePath: join(root, 'work.db'),
    images: { directory, sourceDirectory },
  })
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const paste = (number: number, content = `image ${number}`, extension = 'png'): AgentPromptImageAttachment => {
    const path = join(sourceDirectory, `${randomUUID()}.${extension}`)
    writeFileSync(path, content)
    return { number, path }
  }
  const files = (): string[] => (
    existsSync(directory)
      ? readdirSync(directory, { recursive: true }).map(String).filter((name) => name.includes('.')).sort()
      : []
  )
  return { root, sourceDirectory, directory, store, paste, files }
}

function input(overrides: Partial<WorkCreateInput> = {}): WorkCreateInput {
  return {
    title: 'Clients',
    objective: 'Do what [Image #1] shows',
    criteria: ['Clients can be listed'],
    workspaceIds: ['api'],
    flow: 'full',
    ...overrides,
  }
}

function rejects(action: () => unknown, pattern: RegExp): void {
  assert.throws(action, (error) => error instanceof WorkError && pattern.test(error.message))
}

test('keeps its own copy of the images, which outlives the pasted file', (t) => {
  const { store, directory, paste } = setup(t)
  const pasted = paste(1)
  const work = store.createWork(input({ images: [pasted] }))

  const [image] = work.images!
  assert.equal(image!.number, 1)
  assert.equal(dirname(image!.path), join(directory, work.id))
  assert.notEqual(image!.path, pasted.path)
  rmSync(pasted.path)
  assert.equal(readFileSync(image!.path, 'utf8'), 'image 1')
  assert.deepEqual(store.snapshot().works[0]!.images, work.images)
  assert.equal(store.createWork(input()).images, undefined)
})

test('rejects images that are not pasted ones or of this work', (t) => {
  const { store, root, sourceDirectory, paste, files } = setup(t)
  const other = store.createWork(input({ images: [paste(1)] }))
  const work = store.createWork(input())

  const outside = join(root, `${randomUUID()}.png`)
  writeFileSync(outside, 'secret')
  const nested = join(sourceDirectory, 'nested')
  mkdirSync(nested)
  writeFileSync(join(nested, `${randomUUID()}.png`), 'nested')
  const named = join(sourceDirectory, 'notes.png')
  writeFileSync(named, 'notes')
  const before = files()

  for (const path of [
    outside,
    join(nested, readdirSync(nested)[0]!),
    named,
    join(sourceDirectory, '..', `${randomUUID()}.png`),
    other.images![0]!.path,
  ]) {
    rejects(() => store.updateWork(work.id, { images: [{ number: 1, path }] }), /Invalid images/)
    rejects(() => store.createWork(input({ images: [{ number: 1, path }] })), /Invalid images/)
  }
  rejects(
    () => store.updateWork(work.id, { images: [paste(1), paste(1)] }),
    /Invalid images/,
  )
  const pasted = paste(1)
  rejects(() => store.updateWork(work.id, { images: [pasted, { ...pasted, number: 2 }] }), /Invalid images/)
  rejects(() => store.updateWork(work.id, { images: [paste(1000)] }), /Invalid images/)
  rejects(
    () => store.updateWork(work.id, { images: Array.from({ length: 11 }, (_, index) => paste(index + 1)) }),
    /at most 10 images/,
  )
  assert.deepEqual(files(), before)
  assert.equal(store.snapshot().works[1]!.images, undefined)
})

test('says which image to paste again when its file is gone, and leaves no copies', (t) => {
  const { store, paste, files } = setup(t)
  const gone = paste(2)
  rmSync(gone.path)

  rejects(() => store.createWork(input({ images: [paste(1), gone] })), /\[Image #2\].*paste it again/)

  assert.deepEqual(files(), [])
  assert.deepEqual(store.snapshot().works, [])
})

test('replaces the list in an update: keeps, adds and removes files', (t) => {
  const { store, paste, files } = setup(t)
  const work = store.createWork(input({ images: [paste(1), paste(2)] }))
  const [kept, removed] = work.images!

  const updated = store.updateWork(work.id, { images: [kept!, paste(3, 'third', 'webp')] })

  assert.deepEqual(updated.images![0], kept)
  assert.equal(readFileSync(updated.images![1]!.path, 'utf8'), 'third')
  assert.equal(existsSync(removed!.path), false)
  assert.equal(files().length, 2)
  rejects(() => store.updateWork(work.id, { images: [removed!] }), /\[Image #2\]/)

  assert.deepEqual(store.updateWork(work.id, { title: 'Other' }).images, updated.images)
  assert.equal(files().length, 2)
  assert.equal(store.updateWork(work.id, { images: [] }).images, undefined)
  assert.deepEqual(files(), [])
})

test('a change that fails leaves the files as they were', (t) => {
  const { store, paste, files } = setup(t)
  rejects(() => store.createWork(input({ images: [paste(1)], pending: ['nothing'] })), /Unknown pending item/)
  assert.deepEqual(files(), [])

  const work = store.createWork(input({ images: [paste(1)] }))
  const before = files()
  rejects(() => store.updateWork(work.id, { images: [paste(2)], pending: ['nothing'] }), /Unknown pending item/)

  assert.deepEqual(files(), before)
  assert.deepEqual(store.snapshot().works[0]!.images, work.images)
})

test('images only change while defining or designing', (t) => {
  const { store, paste, files } = setup(t)
  const work = store.createWork(input({ images: [paste(1)], flow: 'short' }))
  store.startWork(work.id)
  const before = files()

  rejects(() => store.updateWork(work.id, { images: [paste(2)] }), /only change while defining/)
  rejects(() => store.updateWork(work.id, { images: [] }), /only change while defining/)

  assert.deepEqual(files(), before)
  assert.deepEqual(store.snapshot().works[0]!.images, work.images)
})

test('reads an image as a data URL', async (t) => {
  const { store, paste } = setup(t)
  const work = store.createWork(input({ images: [paste(1, 'one'), paste(4, 'four', 'jpg')] }))

  assert.equal(await store.readImage(work.id, 1), `data:image/png;base64,${Buffer.from('one').toString('base64')}`)
  assert.equal(await store.readImage(work.id, 4), `data:image/jpeg;base64,${Buffer.from('four').toString('base64')}`)
  await assert.rejects(store.readImage(work.id, 2), { name: 'WorkError', message: /no \[Image #2\]/ })
  await assert.rejects(store.readImage('nope', 1), { name: 'WorkError', message: /Unknown work/ })
  rmSync(work.images![0]!.path)
  await assert.rejects(store.readImage(work.id, 1), { name: 'WorkError', message: /no longer exists/ })
})

test('a registry without an image folder takes none', (t) => {
  const store = createWorkStore({ databasePath: ':memory:' })
  t.after(() => store.close())

  rejects(() => store.createWork(input({ images: [{ number: 1, path: 'a.png' }] })), /no folder to keep images/)
  assert.equal(store.createWork(input({ images: [] })).images, undefined)
})
