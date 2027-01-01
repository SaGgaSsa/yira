import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import test from 'node:test'

import {
  agentSessionExists,
  buildAgentCommand,
  detectInstalledAgentProviders,
  listCodexConversations,
  normalizeResumeId,
} from './providers'

test('builds fixed provider commands from normalized arguments and safe resume ids', () => {
  assert.deepEqual(buildAgentCommand('claude', {
    enabled: true,
    args: [' --model ', '--permission-mode', 'acceptEdits', '', '--danger\n'],
  }), {
    provider: 'claude',
    command: 'claude',
    args: ['--model', '--permission-mode', 'acceptEdits'],
  })

  assert.deepEqual(buildAgentCommand('codex', {
    enabled: true,
    args: ['--profile', 'work'],
  }, 'session-123'), {
    provider: 'codex',
    command: 'codex',
    args: ['--profile', 'work', 'resume', 'session-123', '--no-alt-screen'],
  })
})

test('keeps Codex out of the alternate screen so its output has scrollback', () => {
  assert.deepEqual(buildAgentCommand('codex', { enabled: true }).args, ['--no-alt-screen'])
  assert.deepEqual(
    buildAgentCommand('codex', { enabled: true, args: ['--no-alt-screen', '--profile', 'work'] }).args,
    ['--no-alt-screen', '--profile', 'work'],
  )
  assert.deepEqual(buildAgentCommand('claude', { enabled: true }).args, [])
})

test('starts a new Claude conversation under a preset session id', () => {
  const sessionId = '0b9f6c1e-3d2a-4c5b-8e7f-1a2b3c4d5e6f'
  assert.deepEqual(buildAgentCommand('claude', { enabled: true }, sessionId, { newSession: true }).args, ['--session-id', sessionId])
  assert.deepEqual(buildAgentCommand('codex', { enabled: true }, sessionId, { newSession: true }).args, ['--no-alt-screen'])
})

test('finds saved Claude conversations by session id', async () => {
  const home = await fs.mkdtemp(join(process.cwd(), '.tmp-agent-home-'))
  const previousConfigDir = process.env.CLAUDE_CONFIG_DIR
  delete process.env.CLAUDE_CONFIG_DIR
  try {
    const project = join(home, '.claude', 'projects', 'C--repo')
    await fs.mkdir(project, { recursive: true })
    await fs.writeFile(join(project, 'saved-session.jsonl'), '{}')

    assert.equal(await agentSessionExists('claude', 'saved-session', home), true)
    assert.equal(await agentSessionExists('claude', 'missing-session', home), false)
    assert.equal(await agentSessionExists('claude', '../saved-session', home), false)
    assert.equal(await agentSessionExists('codex', 'missing-session', home), true)
  } finally {
    if (previousConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = previousConfigDir
    await fs.rm(home, { recursive: true, force: true })
  }
})

test('rejects resume identifiers that could be interpreted as paths or options', () => {
  assert.equal(normalizeResumeId(' session_01.A-9 '), 'session_01.A-9')
  for (const value of ['', '   ', '../secret', '/tmp/session', '-help', 'session id', 'session\\id', 'session\u0000id', 'a'.repeat(257), 42, null]) {
    assert.equal(normalizeResumeId(value), null, `expected ${String(value)} to be rejected`)
  }
})

test('detects provider executables from PATH without invoking either provider', async () => {
  const root = await fs.mkdtemp(join(process.cwd(), '.tmp-agent-provider-'))
  try {
    await fs.writeFile(join(root, 'claude'), '#!/bin/sh\nexit 0', { mode: 0o755 })
    await fs.mkdir(join(root, 'codex'))
    const available = await detectInstalledAgentProviders({
      platform: 'linux',
      env: { PATH: root },
    })
    assert.deepEqual(available, { claude: true, codex: false })
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('finds a provider installed only as a native executable when no platform is given', async () => {
  const root = await fs.mkdtemp(join(process.cwd(), '.tmp-agent-provider-'))
  try {
    const executable = process.platform === 'win32' ? 'claude.exe' : 'claude'
    await fs.writeFile(join(root, executable), '', { mode: 0o755 })
    assert.deepEqual(await detectInstalledAgentProviders({ env: { PATH: root } }), { claude: true, codex: false })
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

function rollout(id: string, at: Date, meta: Record<string, unknown> = {}): { path: string[]; name: string; text: string } {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const date = [String(at.getFullYear()), pad(at.getMonth() + 1), pad(at.getDate())]
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map(pad).join('-')
  const payload = {
    id, cwd: 'C:\\work', timestamp: at.toISOString(), originator: 'codex-tui', source: 'cli', thread_source: 'user',
    base_instructions: 'x'.repeat(100_000), ...meta,
  }
  return {
    path: date,
    name: `rollout-${date.join('-')}T${time}-${id}.jsonl`,
    text: `${JSON.stringify({ type: 'session_meta', payload })}\n{"type":"event_msg"}\n`,
  }
}

test('lists the Codex conversations of the terminal started since a moment, also compressed ones', async (t) => {
  const home = await fs.mkdtemp(join(tmpdir(), 'yira-codex-'))
  const previous = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previous
    await fs.rm(home, { recursive: true, force: true })
  })
  const now = new Date()
  const since = now.getTime() - 3 * 24 * 60 * 60 * 1000
  const save = async (file: ReturnType<typeof rollout>, compressed = false): Promise<string> => {
    const directory = join(home, 'sessions', ...file.path)
    await fs.mkdir(directory, { recursive: true })
    const path = join(directory, compressed ? `${file.name}.zst` : file.name)
    await fs.writeFile(path, compressed ? zstdCompressSync(file.text) : file.text)
    return path
  }

  await save(rollout('recent', now))
  await save(rollout('daemon', new Date(since + 60_000), { source: 'vscode' }), true)
  await save(rollout('exec', now, { originator: 'codex_exec', source: 'exec' }))
  await save(rollout('desktop', now, { originator: 'Codex Desktop', source: 'vscode' }))
  await save(rollout('subagent', now, { source: { subagent: 'review' }, thread_source: 'subagent' }))
  // Started before: its file is not even read.
  await save({ ...rollout('older', new Date(since - 60_000)), text: 'not json' })

  const found = await listCodexConversations(since)
  assert.deepEqual(found.map(({ id }) => id).sort(), ['daemon', 'recent'])
  assert.deepEqual(found.find(({ id }) => id === 'recent'), { id: 'recent', cwd: 'C:\\work', createdAt: now.getTime() })

  const broken = await save({ ...rollout('broken', now), text: '{"type":' })
  await assert.rejects(listCodexConversations(since))
  await fs.rm(broken)
})
