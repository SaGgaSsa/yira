import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readClaudeContextWindows, resolveClaudeContextWindow, type ClaudeContextWindows } from './claudeContextWindow'

const payload = (sessionId: string, model: string, size: unknown) => JSON.stringify({
  session_id: sessionId,
  model: { id: model },
  context_window: { context_window_size: size },
})

test('reads windows per session and model, keeping the most recent capture', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yira-context-window-'))
  try {
    const write = async (name: string, content: string, modifiedAt: number) => {
      await writeFile(join(dir, name), content)
      await utimes(join(dir, name), modifiedAt, modifiedAt)
    }
    // Named so that directory order differs from mtime order.
    await write('a.json', payload('session-a', 'model-x', 1_000_000), 2_000)
    await write('b.json', payload('session-b', 'model-x', 200_000), 1_000)
    await write('c.json', payload('session-a', 'model-y', 200_000), 1_000)
    await write('.yira-statusline-1-x.tmp', payload('session-tmp', 'model-tmp', 1_000_000), 3_000)
    await write('broken.json', '{"session_id":', 3_000)
    await write('null.json', 'null', 3_000)
    await write('huge.json', `${payload('session-huge', 'model-huge', 1_000_000)}${' '.repeat(1024 * 1024)}`, 3_000)
    await write('zero.json', payload('session-zero', 'model-zero', 0), 3_000)
    await write('text.json', payload('session-text', 'model-text', '1000000'), 3_000)
    await write('infinite.json', '{"session_id":"session-inf","model":{"id":"model-inf"},"context_window":{"context_window_size":1e999}}', 3_000)
    await mkdir(join(dir, 'folder.json'))

    const windows = await readClaudeContextWindows(dir)
    assert.deepEqual([...windows.bySession].sort(), [
      ['session-a', { model: 'model-x', contextWindow: 1_000_000 }],
      ['session-b', { model: 'model-x', contextWindow: 200_000 }],
    ])
    assert.deepEqual([...windows.byModel].sort(), [['model-x', 1_000_000], ['model-y', 200_000]])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('returns no windows when the status line directory does not exist', async () => {
  const windows = await readClaudeContextWindows(join(tmpdir(), 'yira-context-window-missing', 'statusline'))
  assert.equal(windows.bySession.size, 0)
  assert.equal(windows.byModel.size, 0)
})

test('resolves the window from the session, then the model, then the heuristic', () => {
  const windows: ClaudeContextWindows = {
    bySession: new Map([
      ['session', { model: 'model-x', contextWindow: 500_000 }],
      ['session-long', { model: 'model-z[1m]', contextWindow: 1_000_000 }],
    ]),
    byModel: new Map([['model-x', 1_000_000], ['model-y', 300_000], ['model-small', 100_000]]),
  }
  const resolve = (sessionId: string, model: string | undefined, contextTokens: number) => resolveClaudeContextWindow(sessionId, model, contextTokens, windows)

  assert.deepEqual(resolve('session', 'model-x', 90_000), { contextWindow: 500_000 })
  assert.deepEqual(resolve('session', undefined, 90_000), { contextWindow: 500_000 })
  assert.deepEqual(resolve('session-long', 'model-z', 90_000), { contextWindow: 1_000_000 })
  assert.deepEqual(resolve('session', 'model-y', 90_000), { contextWindow: 300_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', 'model-x', 90_000), { contextWindow: 1_000_000, contextWindowApprox: true })
  assert.deepEqual(resolve('session', 'model-x', 600_000), { contextWindow: 1_000_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', 'unknown', 90_000), { contextWindow: 200_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', undefined, 90_000), { contextWindow: 200_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', 'unknown[1m]', 90_000), { contextWindow: 1_000_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', 'unknown', 200_001), { contextWindow: 1_000_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', 'model-small', 150_000), { contextWindow: 200_000, contextWindowApprox: true })
  assert.deepEqual(resolve('other', 'model-y', 400_000), { contextWindow: 1_000_000, contextWindowApprox: true })
})
