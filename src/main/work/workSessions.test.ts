import assert from 'node:assert/strict'
import test from 'node:test'

import { getAgentPromptIssue } from '@shared/agentPrompt'
import type { BotDefinition } from '@shared/bots'
import type { Environment } from '@shared/environments'
import type { AgentActiveSession } from '@shared/types'
import type { Work, WorkSnapshot, WorkTask, WorkTaskStage } from '@shared/work'

import type { AgentSessionLaunchOptions } from '../ipc/agents'
import { createWorkSessionOpener, type WorkSessionOpenerDependencies } from './workSessions'
import type { WorkSessionInput } from './workStoreContract'

const at = '2026-12-31T00:00:00.000Z'
const workspaces = [
  { id: 'ws-none', name: 'No folder', rootFolderPath: '' },
  { id: 'ws-api', name: 'Api', rootFolderPath: '/repos/api' },
  { id: 'ws-web', name: 'Web', rootFolderPath: '/repos/web' },
  { id: 'ws-same', name: 'Api again', rootFolderPath: '/repos/api' },
  { id: 'ws-gone', name: 'Gone', rootFolderPath: '/repos/gone' },
]

function work(patch: Partial<Work> = {}): Work {
  return {
    id: 'work-1',
    key: 'CLI',
    title: 'Clients\nand "more"',
    objective: 'o',
    criteria: [],
    workspaceIds: ['ws-none', 'ws-api', 'ws-web', 'ws-same', 'ws-gone'],
    flow: 'full',
    phase: 'design',
    design: { status: 'pending', summary: '', contract: '', tasks: [], missingWorkspaces: [] },
    createdAt: at,
    updatedAt: at,
    ...patch,
  }
}

function task(stage: WorkTaskStage): WorkTask {
  return {
    id: 'CLI-1', workId: 'work-1', workspaceId: 'ws-web', title: 'List clients', description: 'd', criteria: [],
    dependsOn: [], stage, evidence: [], rounds: [], failedRounds: 0, createdAt: at, updatedAt: at,
  }
}

const environments: Environment[] = ['Client Número 1', 'Client two', 'Elsewhere'].map((name, index) => ({
  id: `env-${index + 1}`,
  name,
  workspaceIds: [name === 'Elsewhere' ? 'ws-api' : 'ws-web'],
  variablesFile: '',
  variablesMode: 'compose',
}))

function setup(options: { work?: Partial<Work>; task?: WorkTaskStage; language?: 'en' | 'es'; fail?: boolean } = {}) {
  const snapshot: WorkSnapshot = {
    works: [work(options.task ? { phase: 'tasks', ...options.work } : options.work)],
    tasks: options.task ? [task(options.task)] : [],
    questions: [], decisions: [], notDone: [], includes: [], sessions: [], messages: [],
  }
  const launches: Array<{ input: any; options: AgentSessionLaunchOptions }> = []
  const registered: WorkSessionInput[] = []
  const removed: string[] = []
  const active: AgentActiveSession[] = []
  const dependencies: WorkSessionOpenerDependencies = {
    store: {
      snapshot: () => snapshot,
      registerSession: (input) => {
        registered.push(input)
        const stored = { ...input, openedAt: at }
        snapshot.sessions.push(stored)
        return stored
      },
      removeSession: (workspaceId, tileId) => { removed.push(`${workspaceId}/${tileId}`) },
    },
    getLauncher: () => async (input: any, launchOptions = {}) => {
      launches.push({ input, options: launchOptions })
      const worktreeRoot = launchOptions.copyWorktree
        ? `/worktrees/${launchOptions.copyWorktree.name}`
        : input.existingWorktreePath ?? (input.worktree ? '/worktrees/implement' : undefined)
      const target = {
        workspaceId: input.workspaceId,
        tileId: `agent-${launches.length}`,
        provider: input.provider ?? 'claude',
        ...(worktreeRoot ? { worktreeRoot } : {}),
      }
      launchOptions.beforeLaunch?.(target)
      if (options.fail) {
        launchOptions.onLaunchFailed?.(target)
        throw new Error('launch failed')
      }
      active.push({ ...target, sessionId: target.tileId, status: 'done', startedAt: at, lastActivityAt: at })
      return target
    },
    getActiveSessions: () => active,
    getWorkspaces: async () => workspaces,
    getLanguage: () => options.language ?? 'en',
    getEnvironments: () => environments,
    getBot: async (id) => (id === 'bot-tester' ? { id, name: 'Tester', provider: 'codex' } as BotDefinition : null),
    directoryExists: async (path) => path !== '/repos/gone',
  }
  return { open: createWorkSessionOpener(dependencies), launches, registered, removed, active, snapshot }
}

test('opens the design session read-only in the first folder with the others added', async () => {
  const { open, launches, registered } = setup({ language: 'es' })

  const result = await open({ workId: 'work-1', worktree: true })

  assert.deepEqual(result, { workspaceId: 'ws-api', tileId: 'agent-1', provider: 'claude' })
  const [{ input, options }] = launches
  assert.deepEqual(Object.keys(input).sort(), ['prompt', 'workspaceId'])
  assert.equal(input.prompt, 'Diseño: Clients and "more"\nEmpieza llamando a la herramienta work_context.')
  assert.equal(getAgentPromptIssue(input.prompt), null)
  assert.deepEqual(options.addDirectories, ['/repos/web'])
  assert.equal(options.readOnly, true)
  assert.deepEqual(registered, [{ tileId: 'agent-1', workspaceId: 'ws-api', provider: 'claude', workId: 'work-1', stage: 'design' }])
})

test('opens a task in its workspace; only implement writes and may use a worktree', async () => {
  const implement = setup({ task: 'implement' })
  await implement.open({ workId: 'work-1', taskId: 'CLI-1', provider: 'codex', worktree: true })
  assert.deepEqual(implement.launches[0].input, {
    workspaceId: 'ws-web',
    provider: 'codex',
    worktree: true,
    prompt: 'CLI-1: List clients (work: Clients and "more"; stage: implement)\nStart by calling the work_context tool.',
  })
  assert.equal(implement.launches[0].options.readOnly, undefined)
  assert.equal(implement.launches[0].options.addDirectories, undefined)
  assert.equal(implement.registered[0].taskId, 'CLI-1')

  for (const stage of ['test', 'review'] as const) {
    const checked = setup({ task: stage })
    await checked.open({ workId: 'work-1', taskId: 'CLI-1', worktree: true })
    assert.equal(checked.launches[0].input.worktree, undefined)
    assert.equal(checked.launches[0].options.readOnly, stage === 'test' ? 'edit-tools' : true)
    assert.equal(checked.registered[0].stage, stage)
  }
})

test('rejects a second live session for the same task and stage', async () => {
  const { open, active, snapshot } = setup({ task: 'implement' })
  const input = { workId: 'work-1', taskId: 'CLI-1' }

  const [first, second] = await Promise.allSettled([open(input), open(input)])
  assert.equal(first.status, 'fulfilled')
  assert.equal(second.status, 'rejected')
  await assert.rejects(open(input), /already has a running session/)

  // Another stage, or the same one once the session exited, can open.
  snapshot.tasks[0].stage = 'test'
  await open(input)
  snapshot.tasks[0].stage = 'implement'
  active[0].status = 'exited'
  await open(input)
})

test('rejects a second design session of the work', async () => {
  const { open } = setup()
  await open({ workId: 'work-1' })
  await assert.rejects(open({ workId: 'work-1' }), { name: 'WorkError', message: /already has a design session/ })
})

test('rejects what cannot be opened', async () => {
  await assert.rejects(setup().open({ workId: 'nope' }), /Work not found/)
  await assert.rejects(setup().open({ workId: 'work-1', taskId: 'CLI-9' }), /Task not found/)
  await assert.rejects(setup({ task: 'done' }).open({ workId: 'work-1', taskId: 'CLI-1' }), /task is finished/)
  await assert.rejects(setup({ work: { phase: 'done' } }).open({ workId: 'work-1' }), /work is finished/)
  await assert.rejects(setup({ work: { phase: 'define' } }).open({ workId: 'work-1' }), /not in design/)
  await assert.rejects(setup({ work: { workspaceIds: ['ws-none', 'ws-gone'] } }).open({ workId: 'work-1' }), /has a folder/)
})

test('forgets the session when the launch fails, and allows trying again', async () => {
  const { open, removed } = setup({ fail: true })
  await assert.rejects(open({ workId: 'work-1' }), /launch failed/)
  assert.deepEqual(removed, ['ws-api/agent-1'])
  await assert.rejects(open({ workId: 'work-1' }), /launch failed/)
})

const trial = { workId: 'work-1', taskId: 'CLI-1' }

test('design and implement can query the environments of the work', async () => {
  const design = setup({ work: { environmentIds: ['env-1', 'env-3'] } })
  await design.open({ workId: 'work-1' })
  assert.deepEqual(design.launches[0].options.environments, { ids: ['env-1', 'env-3'] })

  const implement = setup({ task: 'implement', work: { environmentIds: ['env-1'] } })
  await implement.open({ ...trial, worktree: true })
  assert.deepEqual(implement.launches[0].options.environments, { ids: ['env-1'] })
  assert.equal(implement.registered[0].worktreeRoot, '/worktrees/implement')

  const review = setup({ task: 'review', work: { environmentIds: ['env-1'] } })
  await review.open(trial)
  assert.equal(review.launches[0].options.environments, undefined)
})

test('a trial runs alone in one environment, in a copy of the implementation', async () => {
  const { open, launches, registered, snapshot } = setup({ task: 'implement' })
  await open({ ...trial, worktree: true })
  snapshot.tasks[0].stage = 'test'

  // The environment does not have to be one of the work.
  await open({ ...trial, environmentId: 'env-1' })

  const { input, options } = launches[1]
  assert.equal(input.prompt.split('\n')[0], 'CLI-1 [Client Número 1]: List clients (work: Clients and "more"; stage: test)')
  assert.equal(input.existingWorktreePath, undefined)
  assert.deepEqual(options.environments, { ids: ['env-1'], requireVariables: true })
  assert.deepEqual(options.copyWorktree, { sourceRoot: '/worktrees/implement', name: 'cli-1-client-numero-1' })
  assert.equal(options.readOnly, 'edit-tools')
  assert.equal(registered[1].environmentId, 'env-1')
  assert.equal(registered[1].worktreeRoot, '/worktrees/cli-1-client-numero-1')
})

test('a trial of a task implemented in the workspace folder copies that folder', async () => {
  const { open, launches, snapshot } = setup({ task: 'implement' })
  await open({ ...trial, worktree: true })
  snapshot.sessions.push({ ...snapshot.sessions[0], tileId: 'later', worktreeRoot: undefined })
  snapshot.tasks[0].stage = 'test'

  await open({ ...trial, environmentId: 'env-2' })
  assert.deepEqual(launches[1].options.copyWorktree, { name: 'cli-1-client-two' })
})

test('test without environment and review open in the worktree of the implementation', async () => {
  for (const stage of ['test', 'review'] as const) {
    const { open, launches, registered, snapshot } = setup({ task: 'implement' })
    await open({ ...trial, worktree: true })
    snapshot.tasks[0].stage = stage
    await open(trial)
    assert.equal(launches[1].input.existingWorktreePath, '/worktrees/implement')
    assert.equal(launches[1].options.optionalWorktree, true)
    assert.equal(launches[1].options.readOnly, stage === 'test' ? 'edit-tools' : true)
    assert.equal(registered[1].worktreeRoot, '/worktrees/implement')
  }
})

test('only a task in test takes an environment its workspace offers', async () => {
  await assert.rejects(setup().open({ workId: 'work-1', environmentId: 'env-1' }), /Only a task in test/)
  await assert.rejects(setup({ task: 'review' }).open({ ...trial, environmentId: 'env-1' }), /Only a task in test/)
  const { open, launches } = setup({ task: 'test' })
  await assert.rejects(open({ ...trial, environmentId: 'gone' }), { name: 'WorkError', message: /no longer exists/ })
  await assert.rejects(open({ ...trial, environmentId: 'env-3' }), { name: 'WorkError', message: /not available/ })
  assert.equal(launches.length, 0)
})

test('several environments can be tried at once, each one until it reports or a round is recorded', async () => {
  const { open, snapshot } = setup({ task: 'test' })
  const first = { ...trial, environmentId: 'env-1' }
  const both = await Promise.allSettled([open(first), open({ ...trial, environmentId: 'env-2' }), open(first)])
  assert.deepEqual(both.map((result) => result.status), ['fulfilled', 'fulfilled', 'rejected'])
  await assert.rejects(open(first), /already being tried in Client Número 1/)
  // A session without an environment does not count for one, nor the other way round.
  await open(trial)

  const task = snapshot.tasks[0]
  task.trials = [{ environmentId: 'env-1', environmentName: 'one', outcome: 'failed', detail: 'd', at }]
  await open(first)

  snapshot.sessions.forEach((session) => { session.openedAt = '2026-12-31T01:00:00.000Z' })
  await assert.rejects(open(first), /already being tried/)
  task.rounds = [{ stage: 'test', passed: false, note: 'n', at: '2026-12-31T02:00:00.000Z' }]
  await open(first)
})

test('opens with a bot, which says the provider', async () => {
  const { open, launches, registered } = setup({ task: 'review' })
  await open({ ...trial, botId: 'bot-tester', provider: 'claude' })

  assert.equal(launches[0].input.botId, 'bot-tester')
  assert.equal('provider' in launches[0].input, false)
  assert.deepEqual([registered[0].botId, registered[0].botName], ['bot-tester', 'Tester'])

  const gone = setup({ task: 'review' })
  await assert.rejects(gone.open({ ...trial, botId: 'gone' }), { name: 'WorkError', message: 'This bot no longer exists' })
  assert.equal(gone.launches.length, 0)
})

test('a check that reported or was followed by a round does not block a new one', async () => {
  for (const stage of ['test', 'review'] as const) {
    const { open, snapshot } = setup({ task: stage })
    await open(trial)
    await assert.rejects(open(trial), /already has a running session/)

    const task = snapshot.tasks[0]
    task.report = { summary: 's', results: [], provider: 'claude', at }
    await open(trial)

    delete task.report
    snapshot.sessions.forEach((session) => { session.openedAt = '2026-12-31T01:00:00.000Z' })
    await assert.rejects(open(trial), /already has a running session/)
    task.rounds = [{ stage, passed: false, note: 'n', at: '2026-12-31T02:00:00.000Z' }]
    await open(trial)
  }
})

test('a trial that cannot launch is not recorded', async () => {
  const { open, removed } = setup({ task: 'test', fail: true })
  await assert.rejects(open({ ...trial, environmentId: 'env-1' }), /launch failed/)
  assert.deepEqual(removed, ['ws-web/agent-1'])
})

test('every session of a work with images can read their folder', async () => {
  const images = [{ number: 1, path: '/images/work-1/a.png' }]

  const design = setup({ work: { images } })
  await design.open({ workId: 'work-1' })
  assert.deepEqual(design.launches[0].options.addDirectories, ['/repos/web', '/images/work-1'])

  for (const stage of ['implement', 'test', 'review'] as const) {
    const opened = setup({ task: stage, work: { images } })
    await opened.open({ workId: 'work-1', taskId: 'CLI-1' })
    assert.deepEqual(opened.launches[0].options.addDirectories, ['/images/work-1'], stage)
  }
})
