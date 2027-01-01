import assert from 'node:assert/strict'
import test from 'node:test'

import { AgentSessionRegistry } from './registry'

const session = {
  sessionId: 'session-1',
  tileId: 'tile-1',
  workspaceId: 'workspace-1',
  provider: 'codex' as const,
}

test('tracks the state the agent reports through to exit', () => {
  let now = 1_000
  const registry = new AgentSessionRegistry({ now: () => now })
  const snapshots: string[] = []
  registry.subscribe((snapshot) => snapshots.push(snapshot.sessions.map((item) => item.status).join(',')))

  const created = registry.register(session)
  assert.equal(created.status, 'done')
  now += 100
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'working'), true)
  now += 100
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input'), true)
  now += 100
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'done'), true)
  now += 100
  assert.equal(registry.markExited('workspace-1', 'tile-1'), true)

  const current = registry.snapshot()
  assert.equal(current.sessions[0].status, 'exited')
  assert.equal(current.sessions[0].startedAt, new Date(1_000).toISOString())
  assert.equal(current.sessions[0].lastActivityAt, new Date(1_400).toISOString())
  assert.deepEqual(snapshots, ['', 'done', 'working', 'needs-input', 'done', 'exited'])
})

test('applies the agent state and detail and emits only when they change', () => {
  let now = 2_000
  const registry = new AgentSessionRegistry({ now: () => now })
  registry.register(session)
  const details: Array<string | undefined> = []
  registry.subscribe((snapshot) => details.push(snapshot.sessions[0]?.statusDetail))

  now += 100
  assert.equal(
    registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input', 'Approve Bash'),
    true,
  )
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'needs-input')
  assert.equal(registry.get('workspace-1', 'tile-1')?.statusDetail, 'Approve Bash')
  assert.equal(registry.get('workspace-1', 'tile-1')?.lastActivityAt, new Date(2_100).toISOString())

  now += 100
  assert.equal(
    registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input', 'Approve Bash'),
    false,
  )
  now += 100
  assert.equal(
    registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input', 'Which file?'),
    true,
  )
  now += 100
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input'), true)

  const current = registry.get('workspace-1', 'tile-1')
  assert.equal(current?.status, 'needs-input')
  assert.equal(current !== null && 'statusDetail' in current, false)
  assert.deepEqual(details, [undefined, 'Approve Bash', 'Which file?', undefined])
})

test('keeps the detail of a failed turn', () => {
  const registry = new AgentSessionRegistry()
  registry.register(session)

  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'error', 'Usage limit reached'), true)
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'error')
  assert.equal(registry.get('workspace-1', 'tile-1')?.statusDetail, 'Usage limit reached')
})

test('rejects agent state from another provider or an exited session', () => {
  const registry = new AgentSessionRegistry()
  registry.register(session)
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'claude', 'working'), false)
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'done')

  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'working'), true)
  assert.equal(registry.markExited('workspace-1', 'tile-1'), true)
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input'), false)
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'exited')
})

test('keys sessions by workspace and tile and rejects unsafe identifiers', () => {
  const registry = new AgentSessionRegistry()
  registry.register(session)
  registry.register({ ...session, workspaceId: 'workspace-2', tileId: 'tile-1', sessionId: 'session-2' })
  assert.equal(registry.snapshot().sessions.length, 2)
  assert.equal(registry.snapshot('workspace-2').sessions[0].sessionId, 'session-2')
  assert.throws(() => registry.register({ ...session, sessionId: '../escape' }), /invalid session/i)
  assert.equal(registry.applyAgentState('', 'tile-1', 'codex', 'working'), false)
})

test('records activity without changing the state the agent reported', () => {
  let now = 2_000
  const registry = new AgentSessionRegistry({ now: () => now })
  registry.register(session)
  registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input', 'Which file?')
  now += 250
  assert.equal(registry.recordActivity('workspace-1', 'tile-1'), true)
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'needs-input')
  assert.equal(registry.get('workspace-1', 'tile-1')?.statusDetail, 'Which file?')
  assert.equal(registry.get('workspace-1', 'tile-1')?.lastActivityAt, new Date(2_250).toISOString())
})

test('re-registering the same live session keeps its status and detail', () => {
  const registry = new AgentSessionRegistry()
  registry.register(session)
  registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'working', 'Running tests')
  registry.register(session)
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'working')
  assert.equal(registry.get('workspace-1', 'tile-1')?.statusDetail, 'Running tests')

  registry.register({ ...session, sessionId: 'session-new' })
  const current = registry.get('workspace-1', 'tile-1')
  assert.equal(current?.status, 'done')
  assert.equal(current !== null && 'statusDetail' in current, false)
})

test('marks a session unseen and seen again, emitting only on a change', () => {
  let now = 1_000
  const registry = new AgentSessionRegistry({ now: () => now })
  registry.register(session)
  const flags: Array<boolean | undefined> = []
  registry.subscribe((snapshot) => flags.push(snapshot.sessions[0]?.unseen))

  now += 100
  assert.equal(registry.updateUnseen('workspace-1', 'tile-1', false), false)
  assert.equal(registry.updateUnseen('workspace-1', 'tile-1', true), true)
  assert.equal(registry.updateUnseen('workspace-1', 'tile-1', true), false)
  assert.equal(registry.get('workspace-1', 'tile-1')?.lastActivityAt, new Date(1_000).toISOString())
  assert.equal(registry.updateUnseen('workspace-1', 'tile-1', false), true)

  const current = registry.get('workspace-1', 'tile-1')
  assert.equal(current !== null && 'unseen' in current, false)
  assert.deepEqual(flags, [undefined, true, undefined])
  assert.equal(registry.updateUnseen('workspace-1', 'missing', true), false)
})

test('keeps the unseen mark across re-registering and drops it on exit', () => {
  const registry = new AgentSessionRegistry()
  registry.register(session)
  registry.updateUnseen('workspace-1', 'tile-1', true)
  registry.register(session)
  assert.equal(registry.get('workspace-1', 'tile-1')?.unseen, true)

  registry.register({ ...session, sessionId: 'session-new' })
  assert.equal(registry.get('workspace-1', 'tile-1')?.unseen, undefined)

  registry.updateUnseen('workspace-1', 'tile-1', true)
  assert.equal(registry.markExited('workspace-1', 'tile-1'), true)
  assert.equal(registry.get('workspace-1', 'tile-1')?.unseen, undefined)
  assert.equal(registry.updateUnseen('workspace-1', 'tile-1', true), false)
})

test('keeps exited sessions exited when late activity or state arrive', () => {
  const registry = new AgentSessionRegistry()
  registry.register(session)
  assert.equal(registry.markExited('workspace-1', 'tile-1'), true)

  assert.equal(registry.recordActivity('workspace-1', 'tile-1'), false)
  assert.equal(registry.applyAgentState('workspace-1', 'tile-1', 'codex', 'needs-input'), false)
  assert.equal(registry.get('workspace-1', 'tile-1')?.status, 'exited')
})

test('contains subscriber failures so registry lifecycle calls remain safe', () => {
  const registry = new AgentSessionRegistry()
  assert.doesNotThrow(() => registry.subscribe(() => { throw new Error('renderer teardown') }))
  assert.doesNotThrow(() => registry.register(session))
})

test('retains Agents View and worktree metadata in runtime snapshots', () => {
  const registry = new AgentSessionRegistry()
  const worktrees = [
    { path: 'C:\\worktrees\\agent-1\\repo-a', baseSha: '0'.repeat(40) },
    { path: 'C:\\worktrees\\agent-1\\repo-b', baseSha: '1'.repeat(40) },
  ]
  const created = registry.register({
    ...session,
    surface: 'agents-view',
    title: 'Fix the login flow',
    worktreeRoot: 'C:\\worktrees\\agent-1',
    worktreeBranch: 'agents/fix-login',
    worktrees,
  })

  assert.deepEqual({
    surface: created.surface,
    title: created.title,
    worktreeRoot: created.worktreeRoot,
    worktreeBranch: created.worktreeBranch,
    worktrees: created.worktrees,
  }, {
    surface: 'agents-view',
    title: 'Fix the login flow',
    worktreeRoot: 'C:\\worktrees\\agent-1',
    worktreeBranch: 'agents/fix-login',
    worktrees,
  })
  assert.throws(() => registry.register({ ...session, title: 'bad\ntitle' }), /invalid agent title/i)
  assert.throws(() => registry.register({ ...session, worktreeRoot: 'x'.repeat(4_097) }), /invalid agent worktree root/i)
  assert.throws(() => registry.register({ ...session, worktrees: Array.from({ length: 33 }, () => worktrees[0]) }), /invalid agent worktrees/i)

  created.worktrees![0].path = 'mutated'
  assert.equal(registry.get('workspace-1', 'tile-1')?.worktrees?.[0].path, worktrees[0].path)
})

test('updates the live terminal title only when its text changes', () => {
  const registry = new AgentSessionRegistry()
  const titles: Array<string | undefined> = []
  registry.register(session)
  registry.subscribe((snapshot) => titles.push(snapshot.sessions[0]?.liveTitle))

  assert.equal(registry.updateLiveTitle('workspace-1', 'tile-1', '⠂ Fix the login flow'), true)
  assert.equal(registry.updateLiveTitle('workspace-1', 'tile-1', '⠂ Fix the login flow'), false)
  assert.equal(registry.updateLiveTitle('workspace-1', 'tile-1', '✳ Fix the login flow'), true)
  assert.equal(registry.updateLiveTitle('workspace-1', 'tile-1', ' '), false)
  assert.equal(registry.updateLiveTitle('workspace-1', 'missing', 'Other'), false)
  assert.equal(registry.get('workspace-1', 'tile-1')?.liveTitle, '✳ Fix the login flow')
  assert.deepEqual(titles, [undefined, '⠂ Fix the login flow', '✳ Fix the login flow'])

  registry.markExited('workspace-1', 'tile-1')
  assert.equal(registry.updateLiveTitle('workspace-1', 'tile-1', 'Renamed'), false)
})

test('keeps the environments of a session in copies of its own', () => {
  const registry = new AgentSessionRegistry()
  const environmentIds = ['env-1', 'env-2']
  registry.register({ sessionId: 's', tileId: 't', workspaceId: 'w', provider: 'claude', environmentIds })
  environmentIds.push('env-3')
  registry.snapshot().sessions[0].environmentIds?.push('env-4')
  assert.deepEqual(registry.get('w', 't')?.environmentIds, ['env-1', 'env-2'])
  assert.throws(() => registry.register({
    sessionId: 's', tileId: 'other', workspaceId: 'w', provider: 'claude', environmentIds: ['a', 'a'],
  }), /Invalid agent environments/)
})

test('a restarted agent loses the turn status and keeps its title', () => {
  const registry = new AgentSessionRegistry()
  const session = { sessionId: 's', tileId: 't', workspaceId: 'w', provider: 'claude' as const }
  registry.register(session)
  registry.applyAgentState('w', 't', 'claude', 'working')
  registry.updateLiveTitle('w', 't', 'Fix the bug')
  const liveTitle = registry.get('w', 't')?.liveTitle
  const restarted = registry.register({ ...session, restarted: true })
  assert.equal(restarted.status, 'done')
  assert.equal(restarted.liveTitle, liveTitle)
})

test('remembers whether the running agent has worked', () => {
  const registry = new AgentSessionRegistry()
  const session = { sessionId: 's', tileId: 't', workspaceId: 'w', provider: 'codex' as const }
  registry.register(session)
  assert.equal(registry.turnState('w', 't'), 'unknown')
  registry.applyAgentState('w', 't', 'codex', 'done')
  assert.equal(registry.turnState('w', 't'), 'idle')
  registry.applyAgentState('w', 't', 'codex', 'working')
  registry.applyAgentState('w', 't', 'codex', 'done')
  registry.register(session)
  assert.equal(registry.turnState('w', 't'), 'worked')
  registry.register({ ...session, restarted: true })
  assert.equal(registry.turnState('w', 't'), 'unknown')
  registry.register({ ...session, tileId: 'prompted', initialStatus: 'working' })
  assert.equal(registry.turnState('w', 'prompted'), 'worked')
  registry.remove('w', 'prompted')
  assert.equal(registry.turnState('w', 'prompted'), 'unknown')
})
