import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import type {
  TerminalDaemonAlert,
  TerminalDaemonEvent,
  TerminalDaemonMethods,
  TerminalDaemonSnapshot,
} from '@shared/terminalDaemonProtocol'
import type { TerminalSessionIdentity, TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import {
  PersistentTerminalSessions,
  type PersistentTerminalSubscriber,
  type PersistentTerminalTransport,
  terminalResultFromSnapshot,
} from './persistentTerminalSessions'
import { AgentSessionRegistry } from './agents/registry'

const identity: TerminalSessionIdentity = { workspaceId: 'workspace-a', tileId: 'tile-a', generation: 7 }
const target: TerminalSessionTarget = { workspaceId: identity.workspaceId, tileId: identity.tileId }

function snapshot(overrides: Partial<TerminalDaemonSnapshot> = {}): TerminalDaemonSnapshot {
  return {
    identity: { ...identity },
    cols: 80,
    rows: 24,
    buffer: 'restored screen',
    sequence: 1,
    pid: 1234,
    ...overrides,
  }
}

class FakeSender extends EventEmitter implements PersistentTerminalSubscriber {
  readonly messages: Array<{ channel: string; payload: unknown }> = []

  private destroyed = false

  isDestroyed(): boolean {
    return this.destroyed
  }

  send(channel: string, payload: unknown): void {
    if (this.destroyed) throw new Error('sender destroyed')
    this.messages.push({ channel, payload })
  }

  destroy(): void {
    this.destroyed = true
    this.emit('destroyed')
  }
}

class FakeTransport implements PersistentTerminalTransport {
  readonly requests: Array<{ method: string; params: unknown }> = []

  private readonly eventListeners = new Set<(event: TerminalDaemonEvent) => void>()

  private readonly disconnectListeners = new Set<(error: Error) => void>()

  private readonly handlers = new Map<string, (params: unknown) => unknown>()

  disconnected = false

  onEvent(callback: (event: TerminalDaemonEvent) => void): () => void {
    this.eventListeners.add(callback)
    return () => this.eventListeners.delete(callback)
  }

  onDisconnect(callback: (error: Error) => void): () => void {
    this.disconnectListeners.add(callback)
    return () => this.disconnectListeners.delete(callback)
  }

  disconnect(): void {
    if (this.disconnected) return
    this.disconnected = true
    const error = new Error('transport disconnected')
    for (const listener of [...this.disconnectListeners]) listener(error)
  }

  request<M extends keyof TerminalDaemonMethods>(
    method: M,
    params: TerminalDaemonMethods[M]['params'],
  ): Promise<TerminalDaemonMethods[M]['result']> {
    this.requests.push({ method, params })
    const handler = this.handlers.get(method)
    const result = handler ? handler(params) : null
    return Promise.resolve(result) as Promise<TerminalDaemonMethods[M]['result']>
  }

  setHandler(method: string, handler: (params: unknown) => unknown): void {
    this.handlers.set(method, handler)
  }

  emitEvent(event: TerminalDaemonEvent): void {
    for (const listener of [...this.eventListeners]) listener(event)
  }

  requestCount(method: string): number {
    return this.requests.filter(request => request.method === method).length
  }
}

function createSessions(
  transport: FakeTransport,
  options: Partial<ConstructorParameters<typeof PersistentTerminalSessions>[0]> = {},
): PersistentTerminalSessions {
  return new PersistentTerminalSessions({ connect: async () => transport, ...options })
}

test('create results report the conversation an agent terminal runs', () => {
  const agent = { provider: 'claude' as const, sessionId: 'fresh-session', startedAt: '2026-01-01T00:00:00.000Z' }
  assert.equal(terminalResultFromSnapshot(snapshot({ agent })).agentSessionId, 'fresh-session')
  assert.equal('agentSessionId' in terminalResultFromSnapshot(snapshot()), false)
})

test('reattach checks attach before the builder and runs launch preparation once', async () => {
  const transport = new FakeTransport()
  const existing = snapshot({ sequence: 4, buffer: 'existing' })
  transport.setHandler('attach', () => existing)
  const sessions = createSessions(transport)
  let builds = 0

  const result = await sessions.create(target, () => {
    builds += 1
    return {
      target,
      executable: '/bin/sh',
      args: [],
      cwd: '/tmp',
      env: {},
      cols: 80,
      rows: 24,
      local: true,
      initialCommand: 'must not run',
    }
  })

  assert.equal(result.sequence, 4)
  assert.equal(builds, 0)
  assert.equal(transport.requestCount('attach'), 1)
  assert.equal(transport.requestCount('create'), 0)
})

test('lists attached terminal sessions with valid process ids', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot({ pid: 1234 }))
  const sessions = createSessions(transport)

  await sessions.attach(target)

  assert.deepEqual(sessions.listRunningTerminalProcesses(), [
    { workspaceId: identity.workspaceId, tileId: identity.tileId, pid: 1234 },
  ])
})

test('does not list attached terminal sessions without a valid process id', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot({ pid: 0 }))
  const sessions = createSessions(transport)

  await sessions.attach(target)

  assert.deepEqual(sessions.listRunningTerminalProcesses(), [])
})

test('rendererAttach captures interleaved events and sends them as live IPC', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => {
    transport.emitEvent({
      event: 'data',
      identity: { ...identity },
      sequence: 2,
      data: '\u001b[6n',
    })
    transport.emitEvent({
      event: 'alert',
      identity: { ...identity },
      sequence: 3,
      alert: { provider: 'codex', event: 'permission', tileId: identity.tileId },
    })
    return snapshot({ sequence: 1 })
  })
  const sessions = createSessions(transport)
  await sessions.attach(target)
  const sender = new FakeSender()

  const result = await sessions.rendererAttach(identity, sender)

  assert.equal(result.sequence, 1)
  assert.deepEqual(sender.messages.map(message => message.channel), [
    `terminal:agentAlert:${identity.tileId}`,
    `terminal:data:${encodeURIComponent(identity.workspaceId)}:${encodeURIComponent(identity.tileId)}:${identity.generation}`,
    `terminal:agentAlert:${identity.tileId}`,
  ])
  assert.equal(sender.messages[1].payload, '\u001b[6n')
  assert.deepEqual(sender.messages[2].payload, {
    provider: 'codex',
    event: 'permission',
    tileId: identity.tileId,
    priority: 'intervention',
  })
})

test('last renderer detach and destroyed WebContents release renderer readiness', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('rendererDetach', () => null)
  const sessions = createSessions(transport)
  await sessions.attach(target)
  const sender = new FakeSender()

  await sessions.rendererAttach(identity, sender)
  sender.destroy()
  await new Promise<void>(resolve => setImmediate(resolve))

  assert.equal(transport.requestCount('rendererDetach'), 1)
})

test('does not leave daemon renderer readiness when the sender is already destroyed', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('rendererDetach', () => null)
  const sessions = createSessions(transport)
  await sessions.attach(target)
  const sender = new FakeSender()
  sender.destroy()

  await assert.rejects(sessions.rendererAttach(identity, sender), /renderer is destroyed/)
  assert.equal(transport.requestCount('rendererDetach'), 1)
})

test('a destroyed second sender does not detach a live first renderer', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('rendererDetach', () => null)
  const sessions = createSessions(transport)
  await sessions.attach(target)
  const first = new FakeSender()
  await sessions.rendererAttach(identity, first)
  const second = new FakeSender()
  second.destroy()

  await assert.rejects(sessions.rendererAttach(identity, second), /renderer is destroyed/)
  assert.equal(transport.requestCount('rendererDetach'), 0)
})

test('hydrate restores agent metadata and maps alert and exit state', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = {
    provider: 'codex' as const,
    sessionId: 'resume-1',
    startedAt: '2024-01-01T00:00:00.000Z',
    surface: 'agents-view' as const,
    title: 'Restore this task',
    worktreeRoot: '/tmp/worktrees/agent-1',
    worktreeBranch: 'agents/restore',
    worktrees: [
      { path: '/tmp/worktrees/agent-1/repo-a', baseSha: 'abcdef123456' },
      { path: '/tmp/worktrees/agent-1/repo-b', baseSha: 'fedcba654321' },
    ],
  }
  const alert: TerminalDaemonAlert = { provider: 'codex', event: 'permission', tileId: identity.tileId }
  transport.setHandler('list', () => [snapshot({ agent, alert, exitEvent: { exitCode: 0 } })])
  transport.setHandler('attach', () => snapshot({ agent, alert, exitEvent: { exitCode: 0 } }))
  const alerts: Array<TerminalDaemonAlert | null> = []
  const sessions = createSessions(transport, {
    registry,
    onAgentAlert: (_identity, state) => alerts.push(state),
  })

  await sessions.hydrate()

  const restored = registry.get(identity.workspaceId, identity.tileId)
  assert.equal(restored?.sessionId, agent.sessionId)
  assert.equal(restored?.startedAt, agent.startedAt)
  assert.equal(restored?.surface, agent.surface)
  assert.equal(restored?.title, agent.title)
  assert.equal(restored?.worktreeRoot, agent.worktreeRoot)
  assert.equal(restored?.worktreeBranch, agent.worktreeBranch)
  assert.deepEqual(restored?.worktrees, agent.worktrees)
  assert.equal(restored?.status, 'exited')
  assert.equal(alerts.length, 1)
  assert.deepEqual(alerts[0], alert)
})

test('moves a running agent session to a tile surface and updates the registry', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = {
    provider: 'claude' as const,
    sessionId: 'session-pin',
    startedAt: '2024-01-01T00:00:00.000Z',
    surface: 'agents-view' as const,
    cwd: 'packages/app',
  }
  transport.setHandler('attach', () => snapshot({ agent }))
  transport.setHandler('setAgentSurface', (params) => {
    const surface = (params as { surface: 'tile' | 'agents-view' }).surface
    return snapshot({ agent: { ...agent, surface } })
  })
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.surface, 'agents-view')
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.cwd, agent.cwd)

  await sessions.setAgentSurface(target, 'tile')

  const request = transport.requests.find(entry => entry.method === 'setAgentSurface')
  assert.deepEqual(request?.params, { identity, surface: 'tile' })
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.surface, 'tile')
})

test('rejects moving an agent session that is no longer running', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => null)
  const sessions = createSessions(transport)

  await assert.rejects(sessions.setAgentSurface(target, 'tile'), /Agent session is no longer running/)
  assert.equal(transport.requestCount('setAgentSurface'), 0)
})

test('explains that a daemon from an older Yira cannot move agent sessions', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'session-old-daemon', startedAt: '2024-01-01T00:00:00.000Z', surface: 'agents-view' as const }
  transport.setHandler('attach', () => snapshot({ agent }))
  transport.setHandler('setAgentSurface', () => Promise.reject(new Error('Unknown terminal daemon method')))
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)

  await assert.rejects(sessions.setAgentSurface(target, 'tile'), /previous version of Yira/)
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.surface, 'agents-view')
})

test('working state updates the registry without reaching the agent-alert callback', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'resume-working', startedAt: '2024-01-01T00:00:00.000Z' }
  transport.setHandler('attach', () => snapshot({ agent }))
  const alerts: Array<TerminalDaemonAlert | null> = []
  const sessions = createSessions(transport, {
    registry,
    onAgentAlert: (_identity, alert) => alerts.push(alert),
  })
  await sessions.attach(target)

  transport.emitEvent({
    event: 'alert',
    identity: { ...identity },
    sequence: 2,
    alert: { provider: 'claude', event: 'input', tileId: identity.tileId },
  })
  transport.emitEvent({ event: 'alert', identity: { ...identity }, sequence: 3, alert: null })
  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 4,
    provider: 'claude',
    state: 'working',
  })

  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'working')
  assert.deepEqual(alerts, [
    { provider: 'claude', event: 'input', tileId: identity.tileId },
    null,
  ])
})

test('an agent-state event updates the registered session state and detail', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'resume-detail', startedAt: '2024-01-01T00:00:00.000Z' }
  transport.setHandler('attach', () => snapshot({ agent }))
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 2,
    provider: 'claude',
    state: 'needs-input',
    detail: 'Approve Bash',
  })
  const waiting = registry.get(identity.workspaceId, identity.tileId)
  assert.equal(waiting?.status, 'needs-input')
  assert.equal(waiting?.statusDetail, 'Approve Bash')

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 3,
    provider: 'claude',
    state: 'done',
  })
  const finished = registry.get(identity.workspaceId, identity.tileId)
  assert.equal(finished?.status, 'done')
  assert.equal(finished !== null && 'statusDetail' in finished, false)
})

test('an agent-state event reports the state for registered and unregistered terminals', async () => {
  const transport = new FakeTransport()
  const reported: Array<{ identity: TerminalSessionIdentity; provider: string; state: string }> = []
  transport.setHandler('attach', () => snapshot())
  const sessions = createSessions(transport, {
    onAgentState: (reportedIdentity, provider, state) => {
      reported.push({ identity: reportedIdentity, provider, state })
    },
  })
  await sessions.attach(target)

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 2,
    provider: 'claude',
    state: 'working',
  })
  const manualIdentity = { workspaceId: 'workspace-b', tileId: 'manual-terminal', generation: 1 }
  transport.emitEvent({
    event: 'agent-state',
    identity: manualIdentity,
    sequence: 1,
    provider: 'codex',
    state: 'done',
  })

  assert.deepEqual(reported, [
    { identity, provider: 'claude', state: 'working' },
    { identity: manualIdentity, provider: 'codex', state: 'done' },
  ])
})

test('a snapshot with agentState restores the state when reconnecting', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'resume-state', startedAt: '2024-01-01T00:00:00.000Z' }
  const restoredSnapshot = snapshot({
    agent,
    sequence: 4,
    agentState: { provider: 'claude', state: 'needs-input', detail: 'Which file?' },
  })
  transport.setHandler('list', () => [restoredSnapshot])
  transport.setHandler('attach', () => restoredSnapshot)
  const sessions = createSessions(transport, { registry })

  await sessions.hydrate()

  const restored = registry.get(identity.workspaceId, identity.tileId)
  assert.equal(restored?.status, 'needs-input')
  assert.equal(restored?.statusDetail, 'Which file?')
})

test('a later snapshot does not replay an older state event', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'resume-replay', startedAt: '2024-01-01T00:00:00.000Z' }
  let attachedSnapshot = snapshot({ agent })
  transport.setHandler('attach', () => attachedSnapshot)
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 2,
    provider: 'claude',
    state: 'working',
  })
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'working')

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 3,
    provider: 'claude',
    state: 'done',
  })
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'done')
  attachedSnapshot = snapshot({ agent, sequence: 3, agentState: { provider: 'claude', state: 'done' } })
  await sessions.attach(target)

  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'done')
})

test('empty input does not change the state or clear an agent alert', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'codex' as const, sessionId: 'resume-2', startedAt: '2024-01-01T00:00:00.000Z' }
  transport.setHandler('attach', () => snapshot({ agent }))
  transport.setHandler('write', () => null)
  const alerts: Array<TerminalDaemonAlert | null> = []
  const sessions = createSessions(transport, {
    registry,
    onAgentAlert: (_identity, alert) => alerts.push(alert),
  })
  await sessions.attach(target)
  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 2,
    provider: 'codex',
    state: 'needs-input',
  })
  const permission: TerminalDaemonAlert = { provider: 'codex', event: 'permission', tileId: identity.tileId }
  transport.emitEvent({ event: 'alert', identity: { ...identity }, sequence: 3, alert: permission })
  await sessions.write(identity, '')

  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'needs-input')
  assert.deepEqual(alerts, [permission])
})

test('terminal protocol replies keep the state and alert until the user types', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'codex' as const, sessionId: 'resume-3', startedAt: '2024-01-01T00:00:00.000Z' }
  transport.setHandler('attach', () => snapshot({ agent }))
  transport.setHandler('rendererAttach', () => snapshot({ agent }))
  transport.setHandler('write', () => null)
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)
  const alertPayloads = (): unknown[] => sender.messages
    .filter((message) => message.channel === `terminal:agentAlert:${identity.tileId}`)
    .map((message) => message.payload)

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 2,
    provider: 'codex',
    state: 'done',
  })
  transport.emitEvent({
    event: 'alert',
    identity: { ...identity },
    sequence: 3,
    alert: { provider: 'codex', event: 'completed', tileId: identity.tileId },
  })

  await sessions.write(identity, '\u001b[I')
  await sessions.write(identity, '\u001b[12;40R\u001b[O')

  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'done')
  assert.deepEqual(alertPayloads(), [
    null,
    { provider: 'codex', event: 'completed', tileId: identity.tileId, priority: 'normal' },
  ])

  await sessions.write(identity, 'next\r')
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'done')
  assert.deepEqual(alertPayloads(), [
    null,
    { provider: 'codex', event: 'completed', tileId: identity.tileId, priority: 'normal' },
    null,
  ])

  transport.emitEvent({
    event: 'alert',
    identity: { ...identity },
    sequence: 4,
    alert: { provider: 'codex', event: 'failed', tileId: identity.tileId },
  })
  assert.deepEqual(alertPayloads().at(-1), {
    provider: 'codex', event: 'failed', tileId: identity.tileId, priority: 'intervention',
  })
})

test('a session stays unseen while its alert exists', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'resume-unseen', startedAt: '2024-01-01T00:00:00.000Z' }
  transport.setHandler('attach', () => snapshot({ agent }))
  transport.setHandler('write', () => null)
  transport.setHandler('acknowledge', () => null)
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)
  const unseen = (): boolean | undefined => registry.get(identity.workspaceId, identity.tileId)?.unseen
  let sequence = 1
  const alert = (event: TerminalDaemonAlert['event'] | null): void => {
    sequence += 1
    transport.emitEvent({
      event: 'alert',
      identity: { ...identity },
      sequence,
      alert: event ? { provider: 'claude', event, tileId: identity.tileId } : null,
    })
  }

  alert('completed')
  assert.equal(unseen(), true)
  await sessions.acknowledge(identity)
  assert.equal(unseen(), undefined)

  alert('permission')
  assert.equal(unseen(), true)
  await sessions.write(identity, '\u001b[I')
  assert.equal(unseen(), true)
  await sessions.write(identity, 'y')
  assert.equal(unseen(), undefined)

  alert('failed')
  assert.equal(unseen(), true)
  alert(null)
  assert.equal(unseen(), undefined)
})

test('adopting a session with a pending alert marks it unseen', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'codex' as const, sessionId: 'resume-pending', startedAt: '2024-01-01T00:00:00.000Z' }
  const alert: TerminalDaemonAlert = { provider: 'codex', event: 'completed', tileId: identity.tileId }
  transport.setHandler('attach', () => snapshot({ agent, alert }))
  const sessions = createSessions(transport, { registry })

  await sessions.attach(target)

  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.unseen, true)
})

test('an alert received before the agent is registered still marks it unseen', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'codex' as const, sessionId: 'resume-early', startedAt: '2024-01-01T00:00:00.000Z' }
  const alert: TerminalDaemonAlert = { provider: 'codex', event: 'input', tileId: identity.tileId }
  transport.setHandler('attach', () => snapshot({ agent, alert, sequence: 2 }))
  const sessions = createSessions(transport, { registry })
  // The first request opens the transport, so the event below is received.
  transport.setHandler('list', () => [])
  await sessions.hydrate()
  transport.emitEvent({ event: 'alert', identity: { ...identity }, sequence: 2, alert })
  assert.equal(registry.get(identity.workspaceId, identity.tileId), null)

  await sessions.attach(target)

  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.unseen, true)
})

test('startsWithPrompt decides the initial status of a new session', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = {
    provider: 'claude' as const,
    sessionId: 'resume-4',
    startedAt: '2024-01-01T00:00:00.000Z',
    startsWithPrompt: true,
  }
  transport.setHandler('attach', () => snapshot({ agent }))
  const restored = createSessions(transport, { registry })
  await restored.attach(target)
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'done')

  const createSession = (createdAgent: typeof agent) => {
    const freshTransport = new FakeTransport()
    const freshRegistry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
    freshTransport.setHandler('attach', () => null)
    freshTransport.setHandler('create', () => snapshot({ agent: createdAgent }))
    const fresh = createSessions(freshTransport, { registry: freshRegistry })
    return { fresh, freshRegistry }
  }
  const build = () => ({ target, executable: '/bin/sh', args: [], cwd: '/tmp', env: {}, cols: 80, rows: 24, local: true })

  const prompted = createSession(agent)
  await prompted.fresh.create(target, build)
  assert.equal(prompted.freshRegistry.get(identity.workspaceId, identity.tileId)?.status, 'working')

  const plain = createSession({ ...agent, startsWithPrompt: false })
  await plain.fresh.create(target, build)
  assert.equal(plain.freshRegistry.get(identity.workspaceId, identity.tileId)?.status, 'done')
})

test('typing does not change the state the agent reported', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry({ now: () => 1_700_000_000_000 })
  const agent = { provider: 'claude' as const, sessionId: 'resume-5', startedAt: '2024-01-01T00:00:00.000Z' }
  transport.setHandler('attach', () => snapshot({ agent }))
  transport.setHandler('write', () => null)
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)

  transport.emitEvent({
    event: 'agent-state',
    identity: { ...identity },
    sequence: 2,
    provider: 'claude',
    state: 'needs-input',
  })
  await sessions.write(identity, 'draft a reply')
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'needs-input')
  await sessions.write(identity, '\r')
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'needs-input')
  await sessions.write(identity, '\u001b')
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.status, 'needs-input')
})

test('workspace deletion waits for an in-flight create and blocks a later create', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => null)
  transport.setHandler('create', () => snapshot())
  transport.setHandler('destroyWorkspace', () => null)
  const sessions = createSessions(transport)
  let releaseBuild!: () => void
  let markBuildStarted!: () => void
  const buildGate = new Promise<void>(resolve => { releaseBuild = resolve })
  const builderStarted = new Promise<void>(resolve => { markBuildStarted = resolve })
  const creating = sessions.create(target, async () => {
    markBuildStarted()
    await buildGate
    return { target, executable: '/bin/sh', args: [], cwd: '/tmp', env: {}, cols: 80, rows: 24, local: true }
  })
  await builderStarted
  const deletion = sessions.destroyWorkspace(identity.workspaceId)
  await assert.rejects(
    sessions.create(target, () => ({ target, executable: '/bin/sh', args: [], cwd: '/tmp', env: {}, cols: 80, rows: 24, local: true })),
    /being deleted/,
  )
  releaseBuild()
  await creating
  await deletion
  assert.equal(transport.requestCount('destroyWorkspace'), 1)
})

test('closing workspace terminals allows creating them again', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => null)
  transport.setHandler('create', () => snapshot())
  transport.setHandler('destroyWorkspace', () => null)
  const sessions = createSessions(transport)

  await sessions.closeWorkspace(identity.workspaceId)
  const created = await sessions.create(target, () => ({
    target,
    executable: '/bin/sh',
    args: [],
    cwd: '/tmp',
    env: {},
    cols: 80,
    rows: 24,
    local: true,
  }))

  assert.deepEqual(created.identity, identity)
  assert.equal(transport.requestCount('destroyWorkspace'), 1)
  assert.equal(transport.requestCount('create'), 1)
})

test('shutdown disconnects transport without destroying daemon sessions', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  const sessions = createSessions(transport)
  await sessions.attach(target)

  await sessions.shutdown()

  assert.equal(transport.disconnected, true)
  assert.equal(transport.requestCount('destroy'), 0)
  assert.equal(transport.requestCount('destroyCurrent'), 0)
  assert.equal(transport.requestCount('destroyWorkspace'), 0)
})

test('a transport disconnect is surfaced and does not silently create another daemon', async () => {
  const first = new FakeTransport()
  first.setHandler('attach', () => snapshot())
  let connectCalls = 0
  const sessions = new PersistentTerminalSessions({
    connect: async () => {
      connectCalls += 1
      return first
    },
  })
  await sessions.attach(target)
  first.disconnect()

  await assert.rejects(sessions.attach(target), /transport disconnected/)
  assert.equal(connectCalls, 1)
})

test('failed creation rejects without an unhandled cleanup promise', async () => {
  const sessions = new PersistentTerminalSessions({
    connect: async () => { throw new Error('cannot connect') },
  })

  await assert.rejects(
    sessions.create(target, () => {
      throw new Error('builder must not run')
    }),
    /cannot connect/,
  )
})

test('late events from a destroyed generation do not replace a newer record', async () => {
  const transport = new FakeTransport()
  const newer = snapshot({ identity: { ...identity, generation: identity.generation + 1 } })
  transport.setHandler('attach', () => newer)
  transport.setHandler('destroy', () => null)
  const alerts: Array<TerminalDaemonAlert | null> = []
  const sessions = createSessions(transport, {
    onAgentAlert: (_identity, alert) => alerts.push(alert),
  })
  await sessions.attach(target)
  transport.emitEvent({
    event: 'alert',
    identity: { ...identity },
    sequence: 20,
    alert: { provider: 'codex', event: 'permission', tileId: identity.tileId },
  })

  assert.deepEqual(alerts, [])
})

test('reads the agent title from the restored screen and from later output', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry()
  const agent = { provider: 'claude' as const, sessionId: 'session-1', startedAt: '2024-01-01T00:00:00.000Z' }
  const restored = snapshot({ agent, buffer: 'screen\u001b]2;✳ Fix the login flow\u0007' })
  transport.setHandler('list', () => [restored])
  transport.setHandler('attach', () => restored)
  const sessions = createSessions(transport, { registry, agentTitleIntervalMs: 0 })

  await sessions.hydrate()
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.liveTitle, '✳ Fix the login flow')

  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: 'out\u001b]0;⠂ Review' })
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 3, data: ' the plan\u0007more' })
  assert.equal(registry.get(identity.workspaceId, identity.tileId)?.liveTitle, '⠂ Review the plan')
  await sessions.shutdown()
})

test('coalesces data chunks within the batch interval into one send', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  const sessions = createSessions(transport, { dataBatchIntervalMs: 30 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: 'abc' })
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 3, data: 'def' })

  const before = sender.messages.filter(message => message.channel.includes('terminal:data:'))
  assert.equal(before.length, 0)

  await new Promise<void>(resolve => setTimeout(resolve, 60))
  const after = sender.messages.filter(message => message.channel.includes('terminal:data:'))
  assert.equal(after.length, 1)
  assert.equal(after[0].payload, 'abcdef')
})

test('flushes pending batched data before an exit event', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  const sessions = createSessions(transport, { dataBatchIntervalMs: 100 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: 'left' })
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 3, data: 'over' })
  transport.emitEvent({ event: 'exit', identity: { ...identity }, sequence: 4, exitEvent: { exitCode: 0 } })

  const dataMessages = sender.messages.filter(message => message.channel.includes('terminal:data:'))
  const exitMessage = sender.messages.find(message => message.channel.includes('terminal:exit:'))
  assert.equal(dataMessages.length, 1)
  assert.equal(dataMessages[0].payload, 'leftover')
  assert.ok(exitMessage)
})

test('flushes pending batched data before an alert event', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  const sessions = createSessions(transport, { dataBatchIntervalMs: 100 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: 'left' })
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 3, data: 'over' })
  transport.emitEvent({ event: 'alert', identity: { ...identity }, sequence: 4, alert: { provider: 'codex', event: 'permission', tileId: identity.tileId } })

  const dataMessages = sender.messages.filter(message => message.channel.includes('terminal:data:'))
  assert.equal(dataMessages.length, 1)
  assert.equal(dataMessages[0].payload, 'leftover')
})

test('removeRenderer discards pending batched data', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  const sessions = createSessions(transport, { dataBatchIntervalMs: 100 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: 'pending' })
  await sessions.rendererDetach(identity, sender)

  await new Promise<void>(resolve => setTimeout(resolve, 130))
  const dataMessages = sender.messages.filter(message => message.channel.includes('terminal:data:'))
  assert.equal(dataMessages.length, 0)
  await sessions.shutdown()
})

test('flow control requests pause once above the high watermark', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('setOutputPaused', () => null)
  const sessions = createSessions(transport, { dataBatchIntervalMs: 0 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  const huge = 'x'.repeat(2_100_000)
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: huge })

  const pauseRequests = transport.requests.filter(request => request.method === 'setOutputPaused')
  assert.equal(pauseRequests.length, 1)
  assert.equal((pauseRequests[0].params as { paused: boolean }).paused, true)
})

test('flow control resumes when unacked characters drop below the low watermark', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('setOutputPaused', () => null)
  const sessions = createSessions(transport, { dataBatchIntervalMs: 0 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  const huge = 'x'.repeat(2_100_000)
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: huge })
  sessions.acknowledgeData(identity, sender, 2_100_000)

  const pauseRequests = transport.requests.filter(request => request.method === 'setOutputPaused')
  assert.equal(pauseRequests.length, 2)
  assert.equal((pauseRequests[0].params as { paused: boolean }).paused, true)
  assert.equal((pauseRequests[1].params as { paused: boolean }).paused, false)
})

test('removing a renderer resumes flow control', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('setOutputPaused', () => null)
  const sessions = createSessions(transport, { dataBatchIntervalMs: 0 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  const huge = 'x'.repeat(2_100_000)
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: huge })
  const pauseCountBefore = transport.requests.filter(request => request.method === 'setOutputPaused').length
  assert.equal(pauseCountBefore, 1)

  await sessions.rendererDetach(identity, sender)
  const requests = transport.requests.filter(request => request.method === 'setOutputPaused')
  assert.equal(requests.length, 2)
  assert.equal((requests[1].params as { paused: boolean }).paused, false)
})

test('a failed setOutputPaused request is not retried and does not throw', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot())
  transport.setHandler('rendererAttach', () => snapshot())
  transport.setHandler('setOutputPaused', () => Promise.reject(new Error('unsupported')))
  const sessions = createSessions(transport, { dataBatchIntervalMs: 0 })
  await sessions.attach(target)
  const sender = new FakeSender()
  await sessions.rendererAttach(identity, sender)

  const huge = 'x'.repeat(2_100_000)
  transport.emitEvent({ event: 'data', identity: { ...identity }, sequence: 2, data: huge })
  await Promise.resolve()
  sessions.acknowledgeData(identity, sender, 2_100_000)

  const requests = transport.requests.filter(request => request.method === 'setOutputPaused')
  assert.equal(requests.length, 1)
  assert.equal((requests[0].params as { paused: boolean }).paused, true)
  await sessions.shutdown()
})

const replacedAgent = {
  provider: 'claude' as const,
  sessionId: 'session-1',
  startedAt: '2026-01-01T00:00:00.000Z',
  surface: 'agents-view' as const,
}

const replacementSpawn = {
  target,
  executable: 'sh',
  args: [],
  cwd: '/tmp',
  env: {},
  cols: 80,
  rows: 24,
  local: true,
  agent: { ...replacedAgent, startedAt: '2026-06-01T00:00:00.000Z', environmentIds: ['env-1'] },
}

test('replaces an agent without the registry ever losing or ending the session', async () => {
  const transport = new FakeTransport()
  const registry = new AgentSessionRegistry()
  transport.setHandler('attach', () => snapshot({ agent: replacedAgent }))
  transport.setHandler('destroyCurrent', () => {
    // The old PTY may still report while it closes.
    transport.emitEvent({ event: 'exit', identity, sequence: 9, exitEvent: { exitCode: 1 } })
    return null
  })
  transport.setHandler('create', (params) => snapshot({
    identity: { ...identity, generation: 8 },
    agent: (params as typeof replacementSpawn).agent,
  }))
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)
  const seen: Array<string | undefined> = []
  registry.subscribe(({ sessions: list }) => { seen.push(list[0]?.status) })

  const result = await sessions.replace(target, () => replacementSpawn)

  assert.equal(result.identity.generation, 8)
  assert.ok(seen.every((status) => status === 'done'), String(seen))
  const session = registry.get(target.workspaceId, target.tileId)
  assert.deepEqual(session?.environmentIds, ['env-1'])
  assert.equal(session?.startedAt, replacedAgent.startedAt)
})

test('keeps the running agent when the replacement cannot be prepared', async () => {
  const transport = new FakeTransport()
  transport.setHandler('attach', () => snapshot({ agent: replacedAgent }))
  const registry = new AgentSessionRegistry()
  const sessions = createSessions(transport, { registry })
  await sessions.attach(target)

  await assert.rejects(sessions.replace(target, () => { throw new Error('DBX is not set up') }), /DBX is not set up/)

  assert.equal(transport.requestCount('destroyCurrent'), 0)
  assert.equal(registry.get(target.workspaceId, target.tileId)?.status, 'done')
})
