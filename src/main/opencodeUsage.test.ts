import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { readOpenCodeUsageSteps } from './opencodeUsage'

function createSchema(database: DatabaseSync): void {
  database.exec('create table session_v2 (id text primary key, directory text, parent_id text)')
  database.exec('create table session_message (id text primary key, session_id text, type text, time_created integer, data text)')
}

function addSession(database: DatabaseSync, id: string, directory: string, parentId: string | null = null): void {
  database.prepare('insert into session_v2 (id, directory, parent_id) values (?, ?, ?)').run(id, directory, parentId)
}

function addMessage(
  database: DatabaseSync,
  id: string,
  sessionId: string,
  type: string,
  time: number,
  data: Record<string, unknown>,
): void {
  database.prepare('insert into session_message (id, session_id, type, time_created, data) values (?, ?, ?, ?, ?)')
    .run(id, sessionId, type, time, JSON.stringify(data))
}

test('reads assistant token usage, models and subagent flags inside the range', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-opencode-'))
  const path = join(dir, 'opencode.db')
  try {
    const database = new DatabaseSync(path)
    try {
      createSchema(database)
      addSession(database, 'root', '/work/app')
      addSession(database, 'sub', '/work/app', 'root')
      addMessage(database, 'm1', 'root', 'assistant', 1_500, {
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } },
      })
      addMessage(database, 'm2', 'sub', 'assistant', 1_600, {
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 1, output: 1 },
      })
      addMessage(database, 'm3', 'root', 'user', 1_700, {
        tokens: { input: 999, output: 999 },
      })
      addMessage(database, 'm4', 'root', 'assistant', 500, {
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 50 },
      })
      addMessage(database, 'm5', 'root', 'assistant', 2_500, {
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 60 },
      })
      addMessage(database, 'm6', 'root', 'assistant', 1_800, {
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 0, output: null, reasoning: undefined, cache: { read: null, write: 0 } },
      })
      addMessage(database, 'm7', 'root', 'assistant', 1_900, {
        tokens: { input: 4 },
      })
    } finally {
      database.close()
    }

    const steps = readOpenCodeUsageSteps(1_000, 2_000, path)
    assert.deepEqual(steps.map((step) => step.id).sort(), ['m1', 'm2', 'm7'])

    const main = steps.find((step) => step.id === 'm1')
    assert.ok(main)
    assert.deepEqual(main.usage, { input: 10, output: 5, reasoning: 2, cacheRead: 3, cacheWrite: 1 })
    assert.equal(main.sessionId, 'root')
    assert.equal(main.directory, '/work/app')
    assert.equal(main.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(main.time, 1_500)
    assert.equal(main.isSubagent, false)

    const subagent = steps.find((step) => step.id === 'm2')
    assert.ok(subagent)
    assert.equal(subagent.isSubagent, true)

    const unknownModel = steps.find((step) => step.id === 'm7')
    assert.ok(unknownModel)
    assert.equal(unknownModel.model, 'unknown')
    assert.equal(unknownModel.usage.input, 4)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('returns no steps when the database file does not exist', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-opencode-'))
  try {
    assert.deepEqual(readOpenCodeUsageSteps(0, Date.now(), join(dir, 'missing.db')), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('returns no steps when OpenCode tables are missing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-opencode-'))
  const path = join(dir, 'opencode.db')
  try {
    const database = new DatabaseSync(path)
    try {
      database.exec('create table other (id text)')
    } finally {
      database.close()
    }
    const originalWarn = console.warn
    console.warn = () => undefined
    try {
      assert.deepEqual(readOpenCodeUsageSteps(0, Date.now(), path), [])
    } finally {
      console.warn = originalWarn
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
