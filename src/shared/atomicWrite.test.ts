import assert from 'node:assert/strict'
import test from 'node:test'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeFileAtomic, writeFileAtomicFollowingLinks } from './atomicWrite'

async function createTemporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'yira-atomic-write-'))
}

test('writes the file and removes the temporary file', async () => {
  const directory = await createTemporaryDirectory()
  try {
    const path = join(directory, 'state.json')
    await writeFileAtomic(path, '{"value":1}')

    assert.equal(await readFile(path, 'utf8'), '{"value":1}')
    assert.deepEqual(await readdir(directory), ['state.json'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('overwrites existing content', async () => {
  const directory = await createTemporaryDirectory()
  try {
    const path = join(directory, 'state.json')
    await writeFileAtomic(path, 'initial')
    await writeFileAtomic(path, 'replacement')

    assert.equal(await readFile(path, 'utf8'), 'replacement')
    assert.deepEqual(await readdir(directory), ['state.json'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('uses unique temporary names for concurrent writes', async () => {
  const directory = await createTemporaryDirectory()
  try {
    const payloads = ['first', 'second', 'third', 'fourth']
    const paths = payloads.map((_, index) => join(directory, `state-${index}.json`))

    await Promise.all(paths.map((path, index) => writeFileAtomic(path, payloads[index])))

    const contents = await Promise.all(paths.map((path) => readFile(path, 'utf8')))
    assert.deepEqual(contents, payloads)
    assert.deepEqual(
      (await readdir(directory)).sort(),
      ['state-0.json', 'state-1.json', 'state-2.json', 'state-3.json'],
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('removes the temporary file when the rename fails', async () => {
  const directory = await createTemporaryDirectory()
  try {
    const target = join(directory, 'target')
    await mkdir(target)

    await assert.rejects(writeFileAtomic(target, 'content'))
    assert.deepEqual(await readdir(directory), ['target'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('following links creates a missing file and overwrites a regular one', async () => {
  const directory = await createTemporaryDirectory()
  try {
    const path = join(directory, 'settings.json')
    await writeFileAtomicFollowingLinks(path, 'initial')
    await writeFileAtomicFollowingLinks(path, 'replacement')

    assert.equal(await readFile(path, 'utf8'), 'replacement')
    assert.deepEqual(await readdir(directory), ['settings.json'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('following links writes to the symlink target and keeps the link', async (context) => {
  const directory = await createTemporaryDirectory()
  try {
    const target = join(directory, 'dotfiles.json')
    const link = join(directory, 'settings.json')
    await writeFile(target, 'initial')
    try {
      await symlink(target, link, 'file')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
      context.skip('symlinks are not permitted on this system')
      return
    }

    await writeFileAtomicFollowingLinks(link, 'replacement')

    assert.equal((await lstat(link)).isSymbolicLink(), true)
    assert.equal(await readFile(target, 'utf8'), 'replacement')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('following links keeps the permissions of the existing file', {
  skip: process.platform === 'win32' && 'POSIX permissions only',
}, async () => {
  const directory = await createTemporaryDirectory()
  try {
    const path = join(directory, 'settings.json')
    await writeFile(path, 'initial')
    for (const mode of [0o600, 0o664]) {
      await chmod(path, mode)
      await writeFileAtomicFollowingLinks(path, 'replacement')
      assert.equal((await stat(path)).mode & 0o777, mode)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
