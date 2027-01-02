import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import {
  createDevDataDirectory,
  getDefaultDevDataDirectory,
  seedDevDataDirectory,
  seedDevWorks,
  stopProfileTerminalDaemon,
} from './dev-workspace.mjs'

test('uses a persistent isolated data directory for default development data', () => {
  assert.equal(getDefaultDevDataDirectory('/home/alice'), join('/home/alice', '.yira-dev'))
})

test('uses an explicitly requested development data directory without treating it as temporary', async () => {
  const rootDirectory = await mkdtemp(join(tmpdir(), 'yira-dev-data-test-'))
  const configuredDirectory = join(rootDirectory, 'configured')

  try {
    const { dataDirectory, temporary } = await createDevDataDirectory({ YIRA_DEV_DATA_DIR: configuredDirectory })

    assert.equal(dataDirectory, configuredDirectory)
    assert.equal(temporary, false)
    assert.ok((await stat(dataDirectory)).isDirectory())
  } finally {
    await rm(rootDirectory, { recursive: true, force: true })
  }
})

test('creates a fresh temporary test profile outside the user and dev profiles', async () => {
  const { dataDirectory, temporary } = await createDevDataDirectory({ YIRA_DEV_DATA_DIR: '/ignored' }, { temporary: true })

  try {
    assert.equal(temporary, true)
    assert.ok(dataDirectory.startsWith(join(tmpdir(), 'yira-test-profile-')))
    assert.ok((await stat(dataDirectory)).isDirectory())
  } finally {
    await rm(dataDirectory, { recursive: true, force: true })
  }
})

test('seeds persistent development data once with three example workspaces', async () => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'yira-dev-seed-'))
  const configPath = join(dataDirectory, 'config.json')

  try {
    await seedDevDataDirectory(dataDirectory)

    const config = JSON.parse(await readFile(configPath, 'utf8'))
    assert.deepEqual(
      config.workspaces.map((workspace) => ({ id: workspace.id, name: workspace.name, type: workspace.config.type })),
      [
        { id: 'dev-development', name: 'Desarrollo', type: 'canvas' },
        { id: 'dev-quick-tasks', name: 'Tareas rápidas', type: 'grid' },
        { id: 'dev-research', name: 'Investigación', type: 'canvas' },
      ],
    )
    assert.equal(config.activeWorkspaceId, 'dev-development')
    await stat(join(dataDirectory, 'workspaces', 'dev-development', '.yira', 'canvas-state.json'))
    await stat(join(dataDirectory, 'workspaces', 'dev-quick-tasks', '.yira', 'grid-state.json'))
    await stat(join(dataDirectory, 'workspaces', 'dev-research', '.yira', 'canvas-state.json'))

    const customizedConfig = '{"workspaces":[],"activeWorkspaceId":"","settings":{}}'
    await writeFile(configPath, customizedConfig)
    await seedDevDataDirectory(dataDirectory)

    assert.equal(await readFile(configPath, 'utf8'), customizedConfig)
  } finally {
    await rm(dataDirectory, { recursive: true, force: true })
  }
})

test('seeds terminal tiles with the platform default shell', async () => {
  const cases = [
    { platform: 'win32', expected: 'powershell' },
    { platform: 'linux', expected: 'bash' },
  ]

  for (const { platform, expected } of cases) {
    const dataDirectory = await mkdtemp(join(tmpdir(), 'yira-dev-shell-'))
    try {
      await seedDevDataDirectory(dataDirectory, platform)

      const canvas = JSON.parse(await readFile(join(dataDirectory, 'workspaces', 'dev-development', '.yira', 'canvas-state.json'), 'utf8'))
      const grid = JSON.parse(await readFile(join(dataDirectory, 'workspaces', 'dev-quick-tasks', '.yira', 'grid-state.json'), 'utf8'))

      assert.equal(canvas.tiles.find((tile) => tile.id === 'dev-terminal').shellProfileId, expected)
      assert.equal(grid.tiles.find((tile) => tile.id === 'quick-terminal').shellProfileId, expected)
    } finally {
      await rm(dataDirectory, { recursive: true, force: true })
    }
  }
})

test('seeds a markdown file opened in a files tile under the workspace root folder', async () => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'yira-dev-files-'))
  try {
    await seedDevDataDirectory(dataDirectory)

    const workspaceDirectory = join(dataDirectory, 'workspaces', 'dev-development')
    const config = JSON.parse(await readFile(join(dataDirectory, 'config.json'), 'utf8'))
    const canvas = JSON.parse(await readFile(join(workspaceDirectory, '.yira', 'canvas-state.json'), 'utf8'))
    const fileTile = canvas.tiles.find((tile) => tile.type === 'files')

    assert.equal(config.workspaces.find((workspace) => workspace.id === 'dev-development').config.rootFolderPath, workspaceDirectory)
    assert.equal(fileTile.filePath, 'PRUEBA.md')
    assert.match(await readFile(join(workspaceDirectory, 'PRUEBA.md'), 'utf8'), /^# Archivo de prueba/)
  } finally {
    await rm(dataDirectory, { recursive: true, force: true })
  }
})

test('stops the terminal daemon recorded in a profile before it is deleted', async () => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'yira-dev-daemon-test-'))
  const killed = []

  try {
    assert.equal(await stopProfileTerminalDaemon(dataDirectory, { kill: async (pid) => { killed.push(pid) } }), false)

    await mkdir(join(dataDirectory, 'terminal-runtime'))
    await writeFile(join(dataDirectory, 'terminal-runtime', 'endpoint.json'), JSON.stringify({ pid: 424242 }))
    assert.equal(await stopProfileTerminalDaemon(dataDirectory, { kill: async (pid) => { killed.push(pid) } }), true)
    assert.deepEqual(killed, [424242])
  } finally {
    await rm(dataDirectory, { recursive: true, force: true })
  }
})

test('turns Work on and seeds a work in each phase, only in a profile without works', async () => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'yira-dev-works-'))
  try {
    await seedDevDataDirectory(dataDirectory)
    assert.equal(JSON.parse(await readFile(join(dataDirectory, 'settings.json'), 'utf8')).work.enabled, true)

    await seedDevWorks(dataDirectory)
    const database = new DatabaseSync(join(dataDirectory, 'work.db'), { readOnly: true })
    const phases = database.prepare('SELECT phase FROM works ORDER BY phase').all().map(({ phase }) => phase)
    const future = database.prepare('SELECT count(*) AS total FROM events WHERE at > ?').get(new Date().toISOString())
    database.close()
    assert.deepEqual(phases, ['define', 'design', 'discarded', 'done', 'tasks', 'tasks'])
    assert.equal(future.total, 0)

    await assert.rejects(seedDevWorks(dataDirectory), /Already exists/)
  } finally {
    await rm(dataDirectory, { recursive: true, force: true })
  }
})
