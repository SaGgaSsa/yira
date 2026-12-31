import assert from 'node:assert/strict'
import test from 'node:test'

import { getAgentPromptIssue } from '@shared/agentPrompt'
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

function setup(options: { work?: Partial<Work>; task?: WorkTaskStage; language?: 'en' | 'es'; fail?: boolean } = {}) {
  const snapshot: WorkSnapshot = {
    works: [work(options.task ? { phase: 'tasks', ...options.work } : options.work)],
    tasks: options.task ? [task(options.task)] : [],
    questions: [], decisions: [], notDone: [], sessions: [], messages: [],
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
      const target = { workspaceId: input.workspaceId, tileId: `agent-${launches.length}`, provider: input.provider ?? 'claude' }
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
  assert.equal(input.prompt, 'Diseño de CLI: Clients and "more"\nEmpieza llamando a la herramienta work_context y responde en español.')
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
    prompt: 'CLI-1: List clients (work CLI: Clients and "more"; stage: implement)\nStart by calling the work_context tool, and reply in English.',
  })
  assert.equal(implement.launches[0].options.readOnly, undefined)
  assert.equal(implement.launches[0].options.addDirectories, undefined)
  assert.equal(implement.registered[0].taskId, 'CLI-1')

  for (const stage of ['test', 'review'] as const) {
    const checked = setup({ task: stage })
    await checked.open({ workId: 'work-1', taskId: 'CLI-1', worktree: true })
    assert.equal(checked.launches[0].input.worktree, undefined)
    assert.equal(checked.launches[0].options.readOnly, true)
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
