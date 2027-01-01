import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, type Socket } from 'node:net'
import test from 'node:test'

import {
  defaultTerminalFactory,
  startTerminalDaemon,
  TerminalDaemonServer,
  type TerminalDaemonPty,
  type TerminalDaemonPtyFactory,
  type TerminalDaemonPtyOptions,
} from './terminalDaemonServer'
import { PROGRAM_STATUS_SUPPORT_REPLY } from './agentProgramStatus'
import type { TerminalDaemonSnapshot } from '@shared/terminalDaemonProtocol'

class FakePty implements TerminalDaemonPty {
  readonly writes: string[] = []
  readonly resizeCalls: Array<{ cols: number; rows: number }> = []
  readonly pid: number
  readonly options: TerminalDaemonPtyOptions
  killed = 0
  exited = false
  resizeError: Error | undefined
  paused = 0
  resumed = 0

  private readonly dataListeners = new Set<(data: string) => void>()
  private readonly exitListeners = new Set<(event: { exitCode: number; signal?: number }) => void>()

  constructor(pid: number, options: TerminalDaemonPtyOptions) {
    this.pid = pid
    this.options = options
  }

  write(data: string): void {
    this.writes.push(data)
  }

  resize(cols: number, rows: number): void {
    if (this.resizeError) throw this.resizeError
    if (this.exited) throw new Error('Cannot resize a pty that has already exited')
    this.resizeCalls.push({ cols, rows })
  }

  kill(): void {
    this.killed += 1
  }

  pause(): void {
    this.paused += 1
  }

  resume(): void {
    this.resumed += 1
  }

  onData(listener: (data: string) => void): { dispose: () => void } {
    this.dataListeners.add(listener)
    return { dispose: () => this.dataListeners.delete(listener) }
  }

  onExit(listener: (event: { exitCode: number; signal?: number }) => void): { dispose: () => void } {
    this.exitListeners.add(listener)
    return { dispose: () => this.exitListeners.delete(listener) }
  }

  emitData(data: string): void {
    for (const listener of [...this.dataListeners]) listener(data)
  }

  emitExit(event: { exitCode: number; signal?: number }): void {
    this.exited = true
    for (const listener of [...this.exitListeners]) listener(event)
  }
}

class FakePtyFactory implements TerminalDaemonPtyFactory {
  readonly instances: FakePty[] = []

  spawn(_executable: string, _args: string[], options: TerminalDaemonPtyOptions): FakePty {
    const pty = new FakePty(10_000 + this.instances.length, options)
    this.instances.push(pty)
    return pty
  }
}

interface DelayedTerminal {
  readonly cols: number
  readonly rows: number
  write(data: string, callback?: () => void): void
  resize(cols: number, rows: number): void
  loadAddon(addon: unknown): void
  dispose(): void
}

function createDelayedTerminalFactory(): {
  factory: (options: { cols: number; rows: number; scrollback: number }) => DelayedTerminal
  pendingWrites: () => number
  release: () => void
} {
  const require = createRequire(import.meta.url)
  const { Terminal } = require('@xterm/headless') as {
    Terminal: new (options: Record<string, unknown>) => DelayedTerminal
  }
  const callbacks: Array<() => void> = []
  let released = false
  return {
    factory: (options) => {
      const terminal = new Terminal({ ...options, allowProposedApi: true })
      const originalWrite = terminal.write.bind(terminal)
      terminal.write = (data, callback) => {
        originalWrite(data, () => {
          if (!callback) return
          if (released) callback()
          else callbacks.push(callback)
        })
      }
      return terminal
    },
    pendingWrites: () => callbacks.length,
    // After release, later writes complete normally so the daemon can drain and close.
    release: () => {
      released = true
      for (const callback of callbacks.splice(0)) callback()
    },
  }
}

interface WireMessage {
  id?: number
  result?: unknown
  error?: string
  event?: string
  sequence?: number
  identity?: unknown
  [key: string]: unknown
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function connectClient(port: number): Promise<{ socket: Socket; messages: WireMessage[] }> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    const messages: WireMessage[] = []
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      buffer += chunk
      for (;;) {
        const index = buffer.indexOf('\n')
        if (index < 0) return
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        try { messages.push(JSON.parse(line) as WireMessage) } catch { /* test helper ignores malformed output. */ }
      }
    })
    socket.once('connect', () => resolve({ socket, messages }))
    socket.once('error', reject)
  })
}

async function request(
  socket: Socket,
  messages: WireMessage[],
  token: string,
  id: number,
  method: string,
  params?: unknown,
): Promise<WireMessage> {
  const body = { id, token, method, ...(params === undefined ? {} : { params }) }
  socket.write(`${JSON.stringify(body)}\n`)
  const deadline = Date.now() + 5_000
  for (;;) {
    const message = messages.find(candidate => candidate.id === id)
    if (message) return message
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for response ${id}`)
    await wait(5)
  }
}

function spawnParams(target: { workspaceId: string; tileId: string }, extra: Record<string, unknown> = {}) {
  return {
    target,
    executable: 'sh',
    args: [],
    cwd: '/tmp',
    env: { ELECTRON_RUN_AS_NODE: '1', TEST_ENV: 'yes' },
    cols: 12,
    rows: 4,
    local: false,
    ...extra,
  }
}

function emitProgramStatus(pty: FakePty, payload: string): void {
  pty.emitData(`\u001b]7501;${payload}\u001b\\`)
}

function encodeMessage(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64')
}

function snapshotResult(response: WireMessage): TerminalDaemonSnapshot {
  assert.equal(response.error, undefined)
  return response.result as TerminalDaemonSnapshot
}

test('starts the idle timer after publishing the endpoint', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  let idleCalls = 0
  const handle = await startTerminalDaemon({
    directory,
    ptyFactory: new FakePtyFactory(),
    token: 'idle-token',
    idleMs: 20,
    onIdle: () => { idleCalls += 1 },
  })
  t.after(() => handle.close())
  await wait(60)
  assert.equal(idleCalls, 1)
})

test('measures emoji with Unicode 11 widths in the daemon terminal', async (t) => {
  const terminal = defaultTerminalFactory({ cols: 20, rows: 2, scrollback: 10 }) as unknown as {
    write(data: string, callback?: () => void): void
    dispose(): void
    buffer: { active: { cursorX: number; getLine(y: number): { getCell(x: number): { getChars(): string } | undefined } | undefined } }
  }
  t.after(() => terminal.dispose())
  await new Promise<void>(resolve => terminal.write('a\u{1F9E9}b', resolve))
  assert.equal(terminal.buffer.active.getLine(0)?.getCell(3)?.getChars(), 'b')
  assert.equal(terminal.buffer.active.cursorX, 4)
})

test('advertises truecolor and Yira as the terminal program to spawned PTYs', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'color-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  t.after(() => client.socket.destroy())

  snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'workspace-a', tileId: 'tile-plain' }),
  ))
  snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'create',
    spawnParams({ workspaceId: 'workspace-a', tileId: 'tile-inherited' }, {
      env: { COLORTERM: '24bit', TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: '1.0.0', TEST_ENV: 'yes' },
    }),
  ))
  snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'create',
    spawnParams({ workspaceId: 'workspace-a', tileId: 'tile-empty' }, { env: { COLORTERM: '' } }),
  ))

  for (const pty of ptyFactory.instances) {
    assert.equal(pty.options.name, 'xterm-256color')
    assert.equal(pty.options.env.COLORTERM, 'truecolor')
    assert.equal(pty.options.env.TERM_PROGRAM, 'yira')
    assert.equal(pty.options.env.TERM_PROGRAM_VERSION, undefined)
  }
  assert.equal(ptyFactory.instances.length, 3)
  assert.equal(ptyFactory.instances[0].options.env.ELECTRON_RUN_AS_NODE, undefined)
  assert.equal(ptyFactory.instances[0].options.env.TEST_ENV, 'yes')
})

test('writes an atomic private endpoint and reattaches parsed screen output after disconnect', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'test-token', idleMs: 5_000 })
  t.after(() => handle.close())

  const endpointPath = join(directory, 'endpoint.json')
  const endpoint = JSON.parse(await readFile(endpointPath, 'utf8')) as typeof handle.endpoint
  assert.deepEqual(endpoint, handle.endpoint)
  if (process.platform !== 'win32') {
    assert.equal((await stat(directory)).mode & 0o777, 0o700)
    assert.equal((await stat(endpointPath)).mode & 0o777, 0o600)
  }

  const first = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    first.socket,
    first.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'workspace-a', tileId: 'tile-a' }),
  ))
  assert.equal(created.cols, 12)
  assert.equal(Number.isSafeInteger(created.identity.generation), true)
  const pty = ptyFactory.instances[0]
  assert.equal(created.pid, pty.pid)
  first.socket.destroy()

  pty.emitData('offline output\r\n')
  await wait(100)

  const second = await connectClient(handle.endpoint.port)
  const attached = snapshotResult(await request(
    second.socket,
    second.messages,
    handle.endpoint.token,
    2,
    'attach',
    { workspaceId: 'workspace-a', tileId: 'tile-a' },
  ))
  assert.match(attached.buffer, /offline output/)
  assert.equal(attached.identity.generation, created.identity.generation)
  assert.equal(attached.cols, 12)

  const resized = await request(
    second.socket,
    second.messages,
    handle.endpoint.token,
    3,
    'resize',
    { identity: created.identity, cols: 20, rows: 8 },
  )
  assert.deepEqual(resized.result, null)
  const fresh = snapshotResult(await request(
    second.socket,
    second.messages,
    handle.endpoint.token,
    4,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual({ cols: fresh.cols, rows: fresh.rows }, { cols: 20, rows: 8 })
  assert.deepEqual(pty.resizeCalls.at(-1), { cols: 20, rows: 8 })
  const nulInput = await request(
    second.socket,
    second.messages,
    handle.endpoint.token,
    5,
    'write',
    { identity: created.identity, data: '\u0000' },
  )
  assert.deepEqual(nulInput.result, null)
  assert.equal(pty.writes.at(-1), '\u0000')
  second.socket.destroy()
})

test('keeps natural exits attachable and destroys detached sessions by workspace', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'exit-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const first = snapshotResult(await request(client.socket, client.messages, handle.endpoint.token, 1, 'create', spawnParams({ workspaceId: 'w', tileId: 'one' })))
  const second = snapshotResult(await request(client.socket, client.messages, handle.endpoint.token, 2, 'create', spawnParams({ workspaceId: 'w', tileId: 'two' })))
  client.socket.destroy()
  ptyFactory.instances[0].emitExit({ exitCode: 7, signal: 2 })
  await wait(40)

  const reconnect = await connectClient(handle.endpoint.port)
  const attached = snapshotResult(await request(reconnect.socket, reconnect.messages, handle.endpoint.token, 3, 'attach', first.identity))
  assert.deepEqual(attached.exitEvent, { exitCode: 7, signal: 2 })
  assert.equal(attached.identity.generation, first.identity.generation)
  reconnect.socket.destroy()

  const destroyClient = await connectClient(handle.endpoint.port)
  const destroyed = await request(destroyClient.socket, destroyClient.messages, handle.endpoint.token, 4, 'destroyWorkspace', { workspaceId: 'w' })
  assert.deepEqual(destroyed.result, null)
  assert.equal(ptyFactory.instances[0].killed, 1)
  assert.equal(ptyFactory.instances[1].killed, 1)
  const list = await request(destroyClient.socket, destroyClient.messages, handle.endpoint.token, 5, 'list')
  assert.deepEqual(list.result, [])
  destroyClient.socket.destroy()
  void second
})

test('answers a shutdown request and then kills every PTY', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  let shutdownRequested = 0
  const handle = await startTerminalDaemon({
    directory,
    ptyFactory,
    token: 'shutdown-token',
    idleMs: 5_000,
    onShutdown: () => {
      shutdownRequested += 1
      void handle.close()
    },
  })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  await request(client.socket, client.messages, handle.endpoint.token, 1, 'create', spawnParams({ workspaceId: 'w', tileId: 'one' }))

  const shutdown = await request(client.socket, client.messages, handle.endpoint.token, 2, 'shutdown')
  assert.deepEqual(shutdown.result, null)
  await wait(40)
  assert.equal(shutdownRequested, 1)
  assert.equal(ptyFactory.instances[0].killed, 1)
  assert.equal(await readFile(join(directory, 'endpoint.json'), 'utf8').catch(() => null), null)
  client.socket.destroy()
})

test('orders all received output before the natural exit event', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'exit-order-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'exit-order' }),
  ))
  const pty = ptyFactory.instances[0]
  pty.emitData('first output\r\n')
  pty.emitData('final output\r\n')
  pty.emitExit({ exitCode: 9 })
  await wait(100)

  const events = client.messages.filter(message => message.event === 'data' || message.event === 'exit')
  assert.deepEqual(events.map(message => message.event), ['data', 'data', 'exit'])
  const snapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.match(snapshot.buffer, /final output/)
  assert.deepEqual(snapshot.exitEvent, { exitCode: 9 })
})

test('does not resize a PTY after exit while final output is draining', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const delayedTerminal = createDelayedTerminalFactory()
  const handle = await startTerminalDaemon({
    directory,
    ptyFactory,
    terminalFactory: delayedTerminal.factory,
    token: 'exit-resize-token',
    idleMs: 5_000,
  })
  t.after(() => handle.close())

  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'exit-resize' }),
  ))
  const pty = ptyFactory.instances[0]
  pty.emitData('final output before exit\r\n')
  pty.emitExit({ exitCode: 130, signal: 2 })

  const resizePromise = request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'resize',
    { identity: created.identity, cols: 120, rows: 40 },
  )
  const snapshotPromise = request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  )
  for (let attempt = 0; attempt < 100 && delayedTerminal.pendingWrites() === 0; attempt += 1) {
    await wait(5)
  }
  assert.equal(delayedTerminal.pendingWrites() > 0, true)
  delayedTerminal.release()

  const [resized, snapshot] = await Promise.all([resizePromise, snapshotPromise])
  assert.equal(resized.error, undefined)
  assert.deepEqual(resized.result, null)
  assert.deepEqual(pty.resizeCalls, [])
  assert.match(snapshotResult(snapshot).buffer, /final output before exit/)
  assert.deepEqual(snapshotResult(snapshot).exitEvent, { exitCode: 130, signal: 2 })

  await wait(40)
  const events = client.messages.filter(message => message.event === 'data' || message.event === 'exit')
  assert.deepEqual(events.map(message => message.event), ['data', 'exit'])
  assert.deepEqual((events.at(-1)?.exitEvent), { exitCode: 130, signal: 2 })
  client.socket.destroy()
})

test('suppresses only the native already-exited resize error', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'resize-error-token', idleMs: 5_000 })
  t.after(() => handle.close())

  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'resize-error' }),
  ))
  const pty = ptyFactory.instances[0]

  pty.resizeError = new Error('Cannot resize a pty that has already exited')
  const expected = await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'resize',
    { identity: created.identity, cols: 120, rows: 40 },
  )
  assert.equal(expected.error, undefined)
  assert.deepEqual(expected.result, null)

  pty.resizeError = new Error('resize is unavailable')
  const unexpected = await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'resize',
    { identity: created.identity, cols: 121, rows: 41 },
  )
  assert.match(unexpected.error ?? '', /resize is unavailable/i)
  client.socket.destroy()
})

test('keeps a live shell writable after Ctrl+C input', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'live-shell-token', idleMs: 5_000 })
  t.after(() => handle.close())

  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'live-shell' }),
  ))
  const pty = ptyFactory.instances[0]

  const input = await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'write',
    { identity: created.identity, data: '\u0003' },
  )
  assert.equal(input.error, undefined)
  assert.deepEqual(input.result, null)
  assert.equal(pty.writes.at(-1), '\u0003')

  const resized = await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'resize',
    { identity: created.identity, cols: 100, rows: 30 },
  )
  assert.equal(resized.error, undefined)
  assert.deepEqual(pty.resizeCalls.at(-1), { cols: 100, rows: 30 })

  pty.emitData('shell prompt after Ctrl+C\r\n')
  await wait(40)
  const snapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    4,
    'snapshot',
    created.identity,
  ))
  assert.match(snapshot.buffer, /shell prompt after Ctrl\+C/)
  assert.equal(snapshot.exitEvent, undefined)
  client.socket.destroy()
})

test('runs prepend and deferred initial commands once, rejects stale identities, and handles alternate screen snapshots', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'command-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'commands' }, {
      prependCommand: 'history setup',
      initialCommand: 'printf ready',
    }),
  ))
  const pty = ptyFactory.instances[0]
  assert.deepEqual(pty.writes, ['history setup\r'])
  pty.emitData('prompt$ ')
  await wait(120)
  assert.deepEqual(pty.writes, ['history setup\r', 'printf ready\r'])
  await wait(120)
  assert.deepEqual(pty.writes, ['history setup\r', 'printf ready\r'])

  pty.emitData('\u001b]2;ALT title\u0007\u001b[?1049h\u001b[2;3HALT')
  await wait(100)
  const alternate = snapshotResult(await request(client.socket, client.messages, handle.endpoint.token, 2, 'snapshot', created.identity))
  assert.match(alternate.buffer, /ALT/)
  assert.match(alternate.buffer, /1049h/)
  assert.equal('title' in alternate, false)
  assert.match(alternate.buffer, /\u001b\]2;/)

  await request(client.socket, client.messages, handle.endpoint.token, 3, 'destroy', created.identity)
  const stale = await request(client.socket, client.messages, handle.endpoint.token, 4, 'write', {
    identity: created.identity,
    data: 'stale',
  })
  assert.match(stale.error ?? '', /stale/i)
  client.socket.destroy()
})

test('authenticates every request and retains local semantic alerts without clients', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'alert-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'agent' }, {
      local: true,
      env: {
        YIRA_AGENT_BRIDGE_URL: 'http://127.0.0.1:1/agent-alert',
        YIRA_AGENT_BRIDGE_TOKEN: 'stale-token',
        YIRA_AGENT_TILE_ID: 'agent',
        TEST_ENV: 'yes',
      },
      agent: {
        provider: 'codex',
        sessionId: 'session-1',
        startedAt: '2026-01-01T00:00:00.000Z',
        surface: 'agents-view',
        title: 'Review the migration',
        worktreeRoot: '/tmp/worktrees/agent-1',
        worktreeBranch: 'agents/migration-review',
        worktrees: [
          { path: '/tmp/worktrees/agent-1/repo-a', baseSha: 'abcdef123456' },
          { path: '/tmp/worktrees/agent-1/repo-b', baseSha: 'fedcba654321' },
        ],
      },
    }),
  ))
  const pty = ptyFactory.instances[0]
  assert.equal(pty.writes.includes(''), false)
  assert.equal(pty.options.env.ELECTRON_RUN_AS_NODE, undefined)
  assert.equal(pty.options.env.YIRA_AGENT_BRIDGE_URL, undefined)
  assert.equal(pty.options.env.YIRA_AGENT_BRIDGE_TOKEN, undefined)
  assert.equal(pty.options.env.YIRA_AGENT_TILE_ID, undefined)
  assert.equal(pty.options.env.TEST_ENV, 'yes')
  assert.equal(created.agent?.provider, 'codex')
  assert.equal(created.agent?.surface, 'agents-view')
  assert.equal(created.agent?.title, 'Review the migration')
  assert.equal(created.agent?.worktreeRoot, '/tmp/worktrees/agent-1')
  assert.equal(created.agent?.worktreeBranch, 'agents/migration-review')
  assert.deepEqual(created.agent?.worktrees, [
    { path: '/tmp/worktrees/agent-1/repo-a', baseSha: 'abcdef123456' },
    { path: '/tmp/worktrees/agent-1/repo-b', baseSha: 'fedcba654321' },
  ])

  const unauthorized = await request(client.socket, client.messages, 'wrong-token', 2, 'list')
  assert.match(unauthorized.error ?? '', /unauthorized/i)
  client.socket.destroy()

  pty.emitData('\u001b]7501;state=done:app=codex\u001b\\')
  const reconnect = await connectClient(handle.endpoint.port)
  t.after(() => reconnect.socket.destroy())
  const retained = snapshotResult(await request(
    reconnect.socket,
    reconnect.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(retained.alert, { provider: 'codex', event: 'completed', tileId: 'agent' })
  assert.deepEqual(retained.agentState, { provider: 'codex', state: 'done' })
})

test('rejects invalid Agents View metadata at daemon spawn validation', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-agent-metadata-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'metadata-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)

  const invalidAgents = [
    { surface: 'other' },
    { title: 'x'.repeat(201) },
    { title: 'bad\ntitle' },
    { worktreeRoot: 'x'.repeat(4_097) },
    { worktreeBranch: 42 },
    { startsWithPrompt: 'yes' },
    { worktrees: [{ path: 'safe', baseSha: 'bad\u007fsha' }] },
    { worktrees: Array.from({ length: 33 }, () => ({ path: 'safe', baseSha: 'abc' })) },
  ]
  for (let index = 0; index < invalidAgents.length; index += 1) {
    const response = await request(
      client.socket,
      client.messages,
      handle.endpoint.token,
      index + 1,
      'create',
      spawnParams({ workspaceId: 'w', tileId: `agent-${index}` }, {
        agent: {
          provider: 'claude',
          sessionId: 'session-1',
          startedAt: '2026-01-01T00:00:00.000Z',
          ...invalidAgents[index],
        },
      }),
    )
    assert.match(response.error ?? '', /invalid terminal agent/i)
  }
  assert.equal(ptyFactory.instances.length, 0)
  client.socket.destroy()
})

test('keeps VT queries with the daemon until a renderer is ready', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'renderer-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'queries' }),
  ))
  const pty = ptyFactory.instances[0]

  pty.emitData('\u001b[6n')
  await wait(80)
  assert.equal(pty.writes.includes('\u001b[1;1R'), true)

  const writesBeforeRenderer = pty.writes.length
  const attached = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'rendererAttach',
    created.identity,
  ))
  assert.equal(attached.sequence, created.sequence + 1)
  pty.emitData('\u001b[6n')
  await wait(80)
  assert.equal(pty.writes.length, writesBeforeRenderer)

  assert.deepEqual((await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'rendererDetach',
    created.identity,
  )).result, null)
  pty.emitData('\u001b[6n')
  await wait(80)
  assert.equal(pty.writes.length, writesBeforeRenderer + 1)

  await request(client.socket, client.messages, handle.endpoint.token, 4, 'rendererAttach', created.identity)
  client.socket.destroy()
  await wait(40)
  const writesBeforeReconnect = pty.writes.length
  pty.emitData('\u001b[6n')
  await wait(80)
  assert.equal(pty.writes.length, writesBeforeReconnect + 1)
})

test('returns a finite snapshot barrier while output continues', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'busy-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'busy' }),
  ))
  const pty = ptyFactory.instances[0]
  let running = true
  pty.emitData('busy output\r\n')
  const producer = setInterval(() => {
    if (running) pty.emitData('busy output\r\n')
  }, 1)
  try {
    const snapshot = snapshotResult(await request(
      client.socket,
      client.messages,
      handle.endpoint.token,
      2,
      'snapshot',
      created.identity,
    ))
    assert.match(snapshot.buffer, /busy output/)
  } finally {
    running = false
    clearInterval(producer)
  }
})

test('preserves all output chunks after PTY backpressure starts', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'backpressure-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'backpressure' }),
  ))
  const pty = ptyFactory.instances[0]
  const output = `${'x'.repeat(8 * 1024 * 1024 + 128)}END\r\n`
  pty.emitData(output)
  const snapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.equal(pty.paused > 0, true)
  assert.match(snapshot.buffer, /END/)
  const emitted = client.messages
    .filter(message => message.event === 'data')
    .map(message => String(message.data ?? ''))
    .join('')
  assert.equal(emitted, output)
})

test('reports failed spawns without an unhandled rejection', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory: TerminalDaemonPtyFactory = {
    spawn: () => {
      throw new Error('spawn failed')
    },
  }
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'failure-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const unhandled: unknown[] = []
  const onUnhandled = (reason: unknown): void => { unhandled.push(reason) }
  process.on('unhandledRejection', onUnhandled)
  try {
    const response = await request(
      client.socket,
      client.messages,
      handle.endpoint.token,
      1,
      'create',
      spawnParams({ workspaceId: 'w', tileId: 'failure' }),
    )
    assert.match(response.error ?? '', /spawn failed/i)
    await wait(40)
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onUnhandled)
    client.socket.destroy()
  }
})

test('waits for a pending creation before destroying a workspace', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  type CreateSession = (this: TerminalDaemonServer, spawn: unknown) => Promise<unknown>
  const prototype = TerminalDaemonServer.prototype as unknown as { createSession: CreateSession }
  const originalCreateSession = prototype.createSession
  let releaseCreate!: () => void
  const createGate = new Promise<void>(resolve => { releaseCreate = resolve })
  let reachedCreate!: () => void
  const createReached = new Promise<void>(resolve => { reachedCreate = resolve })
  prototype.createSession = async function(this: TerminalDaemonServer, spawn: unknown): Promise<unknown> {
    reachedCreate()
    await createGate
    return originalCreateSession.call(this, spawn)
  }
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'pending-destroy-token', idleMs: 5_000 })
  t.after(async () => {
    releaseCreate()
    prototype.createSession = originalCreateSession
    await handle.close()
  })
  const creator = await connectClient(handle.endpoint.port)
  const destroyer = await connectClient(handle.endpoint.port)
  const createResponsePromise = request(
    creator.socket,
    creator.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'pending' }, { local: true }),
  )
  await createReached
  const destroyResponsePromise = request(
    destroyer.socket,
    destroyer.messages,
    handle.endpoint.token,
    1,
    'destroyWorkspace',
    { workspaceId: 'w' },
  )
  let destroySettled = false
  void destroyResponsePromise.then(() => { destroySettled = true })
  await wait(20)
  assert.equal(destroySettled, false)
  releaseCreate()
  const [createResponse, destroyResponse] = await Promise.all([createResponsePromise, destroyResponsePromise])
  assert.deepEqual(destroyResponse.result, null)
  assert.equal(ptyFactory.instances.length, 1)
  assert.equal(ptyFactory.instances[0].killed, 1)
  assert.ok(createResponse.result || createResponse.error)
  creator.socket.destroy()
  destroyer.socket.destroy()
})

test('accepts program status on a local shell without agent metadata', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'shell-status-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'shell' }, { local: true }),
  ))
  const pty = ptyFactory.instances[0]
  emitProgramStatus(pty, 'state=blocked:app=claude-code:kind=permission')
  const permissionSnapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(permissionSnapshot.alert, { provider: 'claude', event: 'permission', tileId: 'shell' })
  assert.deepEqual(permissionSnapshot.agentState, { provider: 'claude', state: 'needs-input' })

  emitProgramStatus(pty, `state=blocked:app=claude-code:kind=question:msg=${encodeMessage('Which file?')}`)
  const questionSnapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(questionSnapshot.alert, {
    provider: 'claude',
    event: 'input',
    tileId: 'shell',
    detail: 'Which file?',
  })
  assert.deepEqual(questionSnapshot.agentState, {
    provider: 'claude',
    state: 'needs-input',
    detail: 'Which file?',
  })

  emitProgramStatus(pty, 'state=working:app=claude-code')
  const workingSnapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    4,
    'snapshot',
    created.identity,
  ))
  assert.equal(workingSnapshot.alert, undefined)
  assert.deepEqual(workingSnapshot.agentState, { provider: 'claude', state: 'working' })
})

test('setOutputPaused pauses and resumes the fake PTY', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'output-pause-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'output-pause' }),
  ))
  const pty = ptyFactory.instances[0]

  const pauseBefore = pty.paused
  const pauseResponse = await request(client.socket, client.messages, handle.endpoint.token, 2, 'setOutputPaused', {
    identity: created.identity,
    paused: true,
  })
  assert.equal(pauseResponse.error, undefined)
  assert.equal(pty.paused, pauseBefore + 1)

  const resumeResponse = await request(client.socket, client.messages, handle.endpoint.token, 3, 'setOutputPaused', {
    identity: created.identity,
    paused: false,
  })
  assert.equal(resumeResponse.error, undefined)
  assert.equal(pty.resumed >= 1, true)
  client.socket.destroy()
})

test('unsubscribing resumes a client-requested output pause', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'unsubscribe-pause-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'unsubscribe-pause' }),
  ))
  const pty = ptyFactory.instances[0]

  const pauseResponse = await request(client.socket, client.messages, handle.endpoint.token, 2, 'setOutputPaused', {
    identity: created.identity,
    paused: true,
  })
  assert.equal(pauseResponse.error, undefined)
  assert.equal(pty.paused >= 1, true)
  const resumedBefore = pty.resumed

  client.socket.destroy()
  await wait(40)
  assert.equal(pty.resumed > resumedBefore, true)
  void handle
})

test('does not resume output while parser flow control is still paused', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const delayedTerminal = createDelayedTerminalFactory()
  const handle = await startTerminalDaemon({
    directory,
    ptyFactory,
    terminalFactory: delayedTerminal.factory,
    token: 'parser-pause-token',
    idleMs: 5_000,
  })
  t.after(() => {
    delayedTerminal.release()
    void handle.close()
  })
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'parser-pause' }),
  ))
  const pty = ptyFactory.instances[0]

  // The PTY pause happens synchronously during receiveData. Keep the headless
  // writes blocked so the queue cannot drain and change that state.
  pty.emitData('x'.repeat(9 * 1024 * 1024))
  assert.equal(pty.paused >= 1, true)
  const pausedCount = pty.paused
  const resumedCount = pty.resumed

  const pauseResponse = await request(client.socket, client.messages, handle.endpoint.token, 2, 'setOutputPaused', {
    identity: created.identity,
    paused: true,
  })
  assert.equal(pauseResponse.error, undefined)
  assert.equal(pty.paused, pausedCount)

  client.socket.destroy()
  await wait(30)
  assert.equal(pty.resumed, resumedCount)
  delayedTerminal.release()
})

test('coalesces many small PTY chunks into fewer larger data events', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'coalescing-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'coalescing' }),
  ))
  const pty = ptyFactory.instances[0]

  for (let index = 0; index < 500; index += 1) {
    pty.emitData('x'.repeat(200))
  }

  const snapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.match(snapshot.buffer, /x/)

  const dataMessages = client.messages.filter(message => message.event === 'data')
  assert.equal(dataMessages.length < 500, true)
  assert.equal(dataMessages.map(message => String(message.data ?? '')).join(''), 'x'.repeat(500 * 200))

  let previousSequence = 0
  for (const message of dataMessages) {
    assert.equal(typeof message.sequence, 'number')
    assert.equal((message.sequence as number) > previousSequence, true)
    previousSequence = message.sequence as number
  }
  client.socket.destroy()
})

test('answers the OSC 7501 support query through the PTY', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'status-query-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'status-query' }),
  ))
  const pty = ptyFactory.instances[0]
  emitProgramStatus(pty, '?')
  snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.equal(pty.writes.includes(PROGRAM_STATUS_SUPPORT_REPLY), true)
})

test('a done report right after idle raises a completion alert that a later idle clears', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'idle-done-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'idle-done' }),
  ))
  const pty = ptyFactory.instances[0]

  emitProgramStatus(pty, 'state=idle:app=claude-code')
  emitProgramStatus(pty, 'state=done:app=claude-code')
  const completed = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(completed.alert, { provider: 'claude', event: 'completed', tileId: 'idle-done' })
  assert.deepEqual(completed.agentState, { provider: 'claude', state: 'done' })

  emitProgramStatus(pty, 'state=idle:app=claude-code')
  const cleared = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.equal(cleared.alert, undefined)
  assert.deepEqual(cleared.agentState, { provider: 'claude', state: 'done' })
})

test('maps blocked question and permission reports to alerts and agent state', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'blocked-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'blocked' }, {
      agent: { provider: 'claude', sessionId: 'session-1', startedAt: '2026-01-01T00:00:00.000Z' },
    }),
  ))
  const pty = ptyFactory.instances[0]

  emitProgramStatus(pty, `state=blocked:app=claude-code:kind=question:msg=${encodeMessage('Which file?')}`)
  const question = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(question.alert, {
    provider: 'claude',
    event: 'input',
    tileId: 'blocked',
    detail: 'Which file?',
  })
  assert.deepEqual(question.agentState, {
    provider: 'claude',
    state: 'needs-input',
    detail: 'Which file?',
  })

  emitProgramStatus(pty, `state=blocked:app=claude-code:kind=permission:msg=${encodeMessage('Approve Bash')}`)
  const permission = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(permission.alert, {
    provider: 'claude',
    event: 'permission',
    tileId: 'blocked',
    detail: 'Approve Bash',
  })
  assert.deepEqual(permission.agentState, {
    provider: 'claude',
    state: 'needs-input',
    detail: 'Approve Bash',
  })
})

test('reports completed for done and failed for error while idle and clear only dismiss alerts', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'finished-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const createTile = async (id: number, tileId: string): Promise<FakePty> => {
    snapshotResult(await request(
      client.socket,
      client.messages,
      handle.endpoint.token,
      id,
      'create',
      spawnParams({ workspaceId: 'w', tileId }),
    ))
    return ptyFactory.instances[ptyFactory.instances.length - 1]
  }

  const donePty = await createTile(1, 'done-tile')
  emitProgramStatus(donePty, 'state=working:app=claude-code')
  emitProgramStatus(donePty, 'state=done:app=claude-code')
  const doneSnapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'attach',
    { workspaceId: 'w', tileId: 'done-tile' },
  ))
  assert.deepEqual(doneSnapshot.alert, { provider: 'claude', event: 'completed', tileId: 'done-tile' })

  const errorPty = await createTile(3, 'error-tile')
  emitProgramStatus(errorPty, 'state=working:app=codex')
  emitProgramStatus(errorPty, 'state=error:app=codex')
  const errorSnapshot = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    4,
    'attach',
    { workspaceId: 'w', tileId: 'error-tile' },
  ))
  assert.deepEqual(errorSnapshot.alert, { provider: 'codex', event: 'failed', tileId: 'error-tile' })
  assert.deepEqual(errorSnapshot.agentState, { provider: 'codex', state: 'error' })

  const quietPty = await createTile(5, 'quiet-tile')
  emitProgramStatus(quietPty, 'state=blocked:app=claude-code:kind=permission')
  const blocked = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    6,
    'attach',
    { workspaceId: 'w', tileId: 'quiet-tile' },
  ))
  assert.deepEqual(blocked.alert, { provider: 'claude', event: 'permission', tileId: 'quiet-tile' })

  emitProgramStatus(quietPty, 'state=idle:app=claude-code')
  const idle = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    7,
    'attach',
    { workspaceId: 'w', tileId: 'quiet-tile' },
  ))
  assert.equal(idle.alert, undefined)
  assert.deepEqual(idle.agentState, { provider: 'claude', state: 'done' })

  emitProgramStatus(quietPty, 'state=blocked:app=claude-code:kind=permission')
  const blockedAgain = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    8,
    'attach',
    { workspaceId: 'w', tileId: 'quiet-tile' },
  ))
  assert.deepEqual(blockedAgain.alert, { provider: 'claude', event: 'permission', tileId: 'quiet-tile' })

  emitProgramStatus(quietPty, 'state=clear')
  const cleared = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    9,
    'attach',
    { workspaceId: 'w', tileId: 'quiet-tile' },
  ))
  assert.equal(cleared.alert, undefined)
  assert.deepEqual(cleared.agentState, { provider: 'claude', state: 'done' })
})

test('keeps the error message of a failed turn and lets a later idle dismiss the alert', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'failed-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'failed' }),
  ))
  const pty = ptyFactory.instances[0]

  emitProgramStatus(pty, 'state=working:app=claude-code')
  emitProgramStatus(pty, `state=error:app=claude-code:msg=${encodeMessage('Usage limit reached')}`)
  const failed = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(failed.alert, {
    provider: 'claude',
    event: 'failed',
    tileId: 'failed',
    detail: 'Usage limit reached',
  })
  assert.deepEqual(failed.agentState, { provider: 'claude', state: 'error', detail: 'Usage limit reached' })

  emitProgramStatus(pty, 'state=idle:app=claude-code')
  const cleared = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.equal(cleared.alert, undefined)
  assert.deepEqual(cleared.agentState, { provider: 'claude', state: 'done' })
})

test('does not raise a repeated blocked report after input clears the alert', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'repeated-blocked-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'repeated-blocked' }, {
      agent: { provider: 'claude', sessionId: 'session-1', startedAt: '2026-01-01T00:00:00.000Z' },
    }),
  ))
  const pty = ptyFactory.instances[0]
  const payload = 'state=blocked:app=claude-code:kind=permission'

  emitProgramStatus(pty, payload)
  const blocked = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(blocked.alert, { provider: 'claude', event: 'permission', tileId: 'repeated-blocked' })

  await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'write',
    { identity: created.identity, data: 'y' },
  )
  const acknowledged = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    4,
    'snapshot',
    created.identity,
  ))
  assert.equal(acknowledged.alert, undefined)

  emitProgramStatus(pty, payload)
  const repeated = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    5,
    'snapshot',
    created.identity,
  ))
  assert.equal(repeated.alert, undefined)
  assert.deepEqual(repeated.agentState, { provider: 'claude', state: 'needs-input' })
})

test('ignores the startup idle of an agent launched with a prompt', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'prompt-idle-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'prompt-idle' }, {
      agent: {
        provider: 'claude',
        sessionId: 'session-1',
        startedAt: '2026-01-01T00:00:00.000Z',
        startsWithPrompt: true,
      },
    }),
  ))
  assert.equal(created.agent?.startsWithPrompt, true)
  const pty = ptyFactory.instances[0]

  emitProgramStatus(pty, 'state=idle:app=claude-code')
  const startup = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.equal('agentState' in startup, false)
  assert.equal(client.messages.filter(message => message.event === 'agent-state').length, 0)

  emitProgramStatus(pty, 'state=working:app=claude-code')
  const working = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(working.agentState, { provider: 'claude', state: 'working' })

  emitProgramStatus(pty, 'state=idle:app=claude-code')
  const finished = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    4,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(finished.agentState, { provider: 'claude', state: 'done' })
})

test('a Codex session ignores Claude reports', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'provider-filter-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'codex-tile' }, {
      agent: { provider: 'codex', sessionId: 'session-1', startedAt: '2026-01-01T00:00:00.000Z' },
    }),
  ))
  const pty = ptyFactory.instances[0]

  emitProgramStatus(pty, 'state=working:app=claude-code')
  const ignored = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.equal('agentState' in ignored, false)

  emitProgramStatus(pty, 'state=done:app=codex')
  const accepted = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(accepted.agentState, { provider: 'codex', state: 'done' })
})

test('a terminal without agent metadata accepts Claude reports and clear keeps the last provider', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'provider-fallback-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const created = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'plain-tile' }),
  ))
  const pty = ptyFactory.instances[0]

  emitProgramStatus(pty, 'state=working:app=claude-code')
  const working = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    2,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(working.agentState, { provider: 'claude', state: 'working' })

  emitProgramStatus(pty, 'state=clear')
  const cleared = snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    3,
    'snapshot',
    created.identity,
  ))
  assert.deepEqual(cleared.agentState, { provider: 'claude', state: 'done' })
})

test('requests the bundled ConPTY on Windows', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-'))
  const ptyFactory = new FakePtyFactory()
  const handle = await startTerminalDaemon({ directory, ptyFactory, token: 'conpty-token', idleMs: 5_000 })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  snapshotResult(await request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    1,
    'create',
    spawnParams({ workspaceId: 'w', tileId: 'conpty' }),
  ))
  const pty = ptyFactory.instances[0]
  if (process.platform === 'win32') {
    assert.equal(pty.options.useConptyDll, true)
  } else {
    assert.equal('useConptyDll' in pty.options, false)
  }
})

test('keeps the environments of an agent and rejects invalid ones', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'yira-daemon-environments-'))
  const handle = await startTerminalDaemon({
    directory, ptyFactory: new FakePtyFactory(), token: 'environments-token', idleMs: 5_000,
  })
  t.after(() => handle.close())
  const client = await connectClient(handle.endpoint.port)
  const agent = { provider: 'claude', sessionId: 'session-1', startedAt: '2026-01-01T00:00:00.000Z' }
  const create = (id: number, tileId: string, environmentIds: unknown) => request(
    client.socket,
    client.messages,
    handle.endpoint.token,
    id,
    'create',
    spawnParams({ workspaceId: 'w', tileId }, { agent: { ...agent, environmentIds } }),
  )

  assert.deepEqual(snapshotResult(await create(1, 'agent-1', ['env-1'])).agent?.environmentIds, ['env-1'])
  assert.match((await create(2, 'agent-2', ['bad id'])).error ?? '', /invalid terminal agent/i)
  client.socket.destroy()
})
