import assert from 'node:assert/strict'
import { appendFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AgentUsageIndex } from './agentUsageIndex'
import type { OpenCodeUsageStep } from './opencodeUsage'

const row = (id: string, output: number, timestamp: string) => JSON.stringify({
  type: 'assistant',
  timestamp,
  sessionId: 'claude-1',
  cwd: '/work/app',
  message: { id, model: 'claude-sonnet', usage: { input_tokens: 5, output_tokens: output } },
})

test('incremental Claude reads wait for complete lines and deduplicate message ids across refreshes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const root = join(dir, 'claude')
    const project = join(root, 'project')
    await mkdir(project, { recursive: true })
    let now = new Date(2026, 8, 28, 12).getTime()
    const stamp = new Date(now).toISOString()
    const file = join(project, 'session.jsonl')
    await writeFile(file, row('m1', 2, stamp))
    await utimes(file, now / 1000, now / 1000)
    const index = new AgentUsageIndex({ now: () => now, roots: { claude: root }, indexPath: join(dir, 'usage-index.json') })
    const request = { period: 'today' as const }
    const first = await index.getHistory(request, ['claude'])
    assert.equal(first.totals.total, 0)
    assert.equal(first.indexing, true)
    await index.refresh(['claude'])
    assert.equal((await index.getHistory(request, ['claude'])).indexing, false)

    now += 61_000
    await appendFile(file, '\n')
    await utimes(file, now / 1000, now / 1000)
    assert.equal((await index.getHistory(request, ['claude'])).totals.total, 7)

    now += 61_000
    await appendFile(file, `${row('m1', 9, stamp)}\n`)
    await utimes(file, now / 1000, now / 1000)
    const snapshot = await index.getHistory(request, ['claude'])
    assert.equal(snapshot.totals.total, 14)
    assert.equal(snapshot.byModel[0]?.tokens, 14)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('Codex context persists across appended reads and truncation replaces old contributions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const root = join(dir, 'codex')
    const day = join(root, '2026', '09', '28')
    await mkdir(day, { recursive: true })
    let now = new Date(2026, 8, 28, 12).getTime()
    const stamp = new Date(now).toISOString()
    const file = join(day, 'session.jsonl')
    const meta = JSON.stringify({ type: 'session_meta', payload: { id: 'codex-1', cwd: '/work/app', model: 'gpt-test' } })
    await writeFile(file, `${meta}\n`)
    await utimes(file, now / 1000, now / 1000)
    const index = new AgentUsageIndex({ now: () => now, roots: { codex: root }, indexPath: join(dir, 'usage-index.json') })
    const request = { period: 'today' as const }
    const first = await index.getHistory(request, ['codex'])
    assert.equal(first.indexing, true)
    await index.refresh(['codex'])

    now += 61_000
    const event = JSON.stringify({
      type: 'event_msg',
      timestamp: stamp,
      payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 3 } } },
    })
    await appendFile(file, `${event}\n`)
    await utimes(file, now / 1000, now / 1000)
    assert.equal((await index.getHistory(request, ['codex'])).totals.total, 13)

    now += 61_000
    await writeFile(file, `${meta}\n`)
    await utimes(file, now / 1000, now / 1000)
    assert.equal((await index.getHistory(request, ['codex'])).totals.total, 0)
    assert.equal((await index.getHistory(request, ['codex'], [])).byWorkspace.length, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('history builds zero-filled local series, filters providers and skips disabled agents', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const root = join(dir, 'claude')
    const project = join(root, 'project')
    await mkdir(project, { recursive: true })
    const now = new Date(2026, 8, 28, 12).getTime()
    const disabledFile = join(project, 'disabled.jsonl')
    await writeFile(disabledFile, `${row('disabled-message', 10, new Date(now).toISOString())}\n`)
    await utimes(disabledFile, now / 1000, now / 1000)
    const index = new AgentUsageIndex({ now: () => now, roots: { claude: root }, indexPath: join(dir, 'usage-index.json') })
    const first = await index.getHistory({ period: 'today', providers: ['claude'] }, ['claude', 'codex'])
    assert.equal(first.indexing, true)
    await index.refresh(['claude', 'codex'])

    const today = await index.getHistory({ period: 'today', providers: ['claude'] }, ['claude', 'codex'])
    assert.equal(today.series.points.length, 24)
    assert.equal(today.byModel[0]?.model, 'claude-sonnet')
    assert.deepEqual(today.providers, ['claude'])
    const week = await index.getHistory({ period: '7d', providers: ['claude'] }, ['claude'])
    assert.equal(week.series.points.length, 7)
    const disabled = await index.getHistory({ period: '30d' }, [])
    assert.deepEqual(disabled.providers, [])
    assert.equal(disabled.series.points.length, 30)
    assert.deepEqual(Object.keys(JSON.parse(await readFile(join(dir, 'usage-index.json'), 'utf8')).files), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('unchanged index is not persisted again after an incremental refresh', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const root = join(dir, 'claude')
    const project = join(root, 'project')
    await mkdir(project, { recursive: true })
    let now = new Date(2026, 8, 28, 12).getTime()
    const file = join(project, 'session.jsonl')
    await writeFile(file, `${row('stable', 1, new Date(now).toISOString())}\n`)
    await utimes(file, now / 1000, now / 1000)
    let writes = 0
    const index = new AgentUsageIndex({
      now: () => now,
      roots: { claude: root },
      indexPath: join(dir, 'usage-index.json'),
      onPersist: () => { writes += 1 },
    })
    await index.getHistory({ period: 'today' }, ['claude'])
    await index.refresh(['claude'])
    assert.equal(writes, 1)
    now += 61_000
    await index.refresh(['claude'])
    assert.equal(writes, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('OpenCode steps join the history as a usage source with request counts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const now = new Date(2026, 8, 28, 12).getTime()
    const steps: OpenCodeUsageStep[] = [
      {
        id: 'step-1',
        sessionId: 'session-1',
        directory: '/work/app',
        model: 'opencode-go/deepseek-v4.1-flash',
        time: now - 60_000,
        isSubagent: false,
        usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 1, reasoning: 2 },
      },
      {
        id: 'step-2',
        sessionId: 'session-2',
        directory: '/work/app',
        model: 'opencode-go/deepseek-v4.1-flash',
        time: now - 30_000,
        isSubagent: true,
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      },
    ]
    let reads = 0
    const index = new AgentUsageIndex({
      now: () => now,
      roots: {},
      indexPath: join(dir, 'usage-index.json'),
      readOpenCodeSteps: () => {
        reads += 1
        return steps
      },
    })
    const workspaces = [{ id: 'workspace-1', rootFolderPath: '/work/app' }]
    await index.refresh(['opencode'])
    const snapshot = await index.getHistory({ period: 'today' }, ['opencode'], workspaces)

    assert.equal(reads, 1)
    assert.deepEqual(snapshot.providers, ['opencode'])
    assert.equal(snapshot.totals.total, 23)
    assert.equal(snapshot.totals.messages, 2)
    assert.equal(snapshot.totals.sessions, 1)
    assert.deepEqual(snapshot.byProvider, [{ provider: 'opencode', tokens: 23, requests: 2 }])
    assert.deepEqual(snapshot.byModel, [{
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      tokens: 23,
      requests: 2,
    }])
    assert.deepEqual(snapshot.byWorkspace, [{ workspaceId: 'workspace-1', tokens: 23 }])

    let disabledReads = 0
    const disabled = new AgentUsageIndex({
      now: () => now,
      roots: {},
      indexPath: join(dir, 'disabled-index.json'),
      readOpenCodeSteps: () => {
        disabledReads += 1
        return steps
      },
    })
    await disabled.refresh(['claude'])
    const history = await disabled.getHistory({ period: 'today' }, ['claude'])
    assert.equal(disabledReads, 0)
    assert.deepEqual(history.providers, ['claude'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('recent Claude sessions use the context window captured by the status line', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const root = join(dir, 'claude')
    const statusLineRoot = join(dir, 'statusline')
    await mkdir(root, { recursive: true })
    await mkdir(statusLineRoot, { recursive: true })
    const now = new Date(2026, 8, 28, 12).getTime()
    const file = join(root, 'session.jsonl')
    await writeFile(file, `${JSON.stringify({
      type: 'assistant',
      timestamp: new Date(now).toISOString(),
      sessionId: 'claude-1',
      message: { id: 'm1', model: 'claude-opus-5-6', usage: { input_tokens: 90_000, output_tokens: 4 } },
    })}\n`)
    await utimes(file, now / 1000, now / 1000)
    await writeFile(join(statusLineRoot, 'claude-1.json'), JSON.stringify({ session_id: 'claude-1', model: { id: 'claude-opus-5-6' }, context_window: { context_window_size: 1_000_000 } }))
    const index = new AgentUsageIndex({ now: () => now, roots: { claude: root }, statusLineRoot, indexPath: join(dir, 'usage-index.json') })
    await index.refresh(['claude'])
    const [session] = (await index.getHistory({ period: 'today' }, ['claude'])).recentSessions
    assert.equal(session?.contextTokens, 90_000)
    assert.equal(session?.contextWindow, 1_000_000)
    assert.equal(session?.contextWindowApprox, undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('recent Claude sessions show the main conversation when a subagent answered last', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-index-'))
  try {
    const root = join(dir, 'claude')
    await mkdir(join(root, 'claude-1', 'subagents'), { recursive: true })
    const now = new Date(2026, 8, 28, 12).getTime()
    const writeTranscript = async (path: string, sessionId: string, minutesAgo: number, model: string, inputTokens: number, isSidechain: boolean): Promise<void> => {
      await writeFile(path, `${JSON.stringify({
        type: 'assistant',
        timestamp: new Date(now - minutesAgo * 60_000).toISOString(),
        sessionId,
        isSidechain,
        message: { id: `${sessionId}-${isSidechain}`, model, usage: { input_tokens: inputTokens, output_tokens: 4 } },
      })}\n`)
      await utimes(path, now / 1000, now / 1000)
    }
    // The main conversation has been waiting for its subagent for longer than the recent window.
    await writeTranscript(join(root, 'claude-1.jsonl'), 'claude-1', 40, 'claude-opus-5-6', 90_000, false)
    await writeTranscript(join(root, 'claude-1', 'subagents', 'agent-a.jsonl'), 'claude-1', 1, 'claude-sonnet-5-6', 12_000, true)
    await writeTranscript(join(root, 'agent-b.jsonl'), 'claude-2', 2, 'claude-sonnet-5-6', 7_000, true)
    const index = new AgentUsageIndex({ now: () => now, roots: { claude: root }, statusLineRoot: join(dir, 'statusline'), indexPath: join(dir, 'usage-index.json') })
    await index.refresh(['claude'])
    const [session, orphan] = (await index.getHistory({ period: 'today' }, ['claude'])).recentSessions
    assert.equal(session?.sessionId, 'claude-1')
    assert.equal(session?.model, 'claude-opus-5-6')
    assert.equal(session?.contextTokens, 90_000)
    assert.equal(session?.lastActivityAt, new Date(now - 60_000).toISOString())
    assert.equal(orphan?.sessionId, 'claude-2')
    assert.equal(orphan?.model, undefined)
    assert.equal(orphan?.contextTokens, undefined)
    assert.equal(orphan?.contextWindow, undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
