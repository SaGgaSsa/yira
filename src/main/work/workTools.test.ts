import assert from 'node:assert/strict'
import test from 'node:test'

import type { Environment } from '@shared/environments'
import type { Work, WorkSession, WorkSnapshot, WorkStage, WorkTask } from '@shared/work'

import {
  createWorkToolProvider,
  formatWorkContext,
  MAX_SEARCH_LENGTH,
  MAX_SEARCH_RESULTS,
  MAX_WORK_CONTEXT_LENGTH,
  type WorkToolDependencies,
} from './workTools'

const scope = { workspaceId: 'ws-api', tileId: 'tile-1' }
const at = '2026-12-31T00:00:00.000Z'
const workspaces = [
  { id: 'ws-api', name: 'Api' },
  { id: 'ws-web', name: 'Web' },
  { id: 'ws-docs', name: 'Docs' },
  { id: 'ws-twin-1', name: 'Twin' },
  { id: 'ws-twin-2', name: 'twin' },
]

const environments: Environment[] = [['env-a', 'Client A'], ['env-b', 'Client B'], ['env-c', 'Client C']]
  .map(([id, name]) => ({
    id: id!, name: name!, workspaceIds: ['ws-api'],
    variablesFile: '', variablesMode: 'compose',
  }))

function session(stage: WorkStage, taskId?: string): WorkSession {
  return { ...scope, provider: 'claude', workId: 'work-1', stage, openedAt: at, ...(taskId ? { taskId } : {}) }
}

function task(id: string, patch: Partial<WorkTask> = {}): WorkTask {
  return {
    id,
    workId: 'work-1',
    workspaceId: 'ws-api',
    title: `Title ${id}`,
    description: `Description ${id}`,
    criteria: [`Criterion ${id}`],
    dependsOn: [],
    stage: 'implement',
    evidence: [],
    rounds: [],
    failedRounds: 0,
    createdAt: at,
    updatedAt: at,
    ...patch,
  }
}

function snapshot(design: Partial<Work['design']> = {}): WorkSnapshot {
  return {
    works: [{
      id: 'work-1',
      key: 'CLI',
      title: 'Clients',
      objective: 'Manage clients',
      criteria: ['Clients can be listed'],
      workspaceIds: ['ws-api', 'ws-web'],
      flow: 'full',
      phase: 'tasks',
      design: {
        status: 'approved',
        summary: 'The summary',
        contract: 'GET /clients',
        tasks: [],
        missingWorkspaces: [],
        ...design,
      },
      createdAt: at,
      updatedAt: at,
    }],
    tasks: [
      task('CLI-1', { stage: 'done', evidence: [{ criterion: 'Criterion CLI-1', evidence: 'tests pass' }] }),
      task('CLI-2', { dependsOn: ['CLI-1'], rounds: [{ stage: 'test', passed: false, note: 'It returns 500', at }] }),
    ],
    questions: [
      { id: 'P1', workId: 'work-1', stage: 'design', text: 'Soft delete?', context: 'Audit', options: ['yes', 'no'], recommended: 'yes', createdAt: at, taskIds: ['CLI-2'] },
      { id: 'P2', workId: 'work-1', stage: 'design', text: 'Page size?', context: 'List', options: [], answer: '50', createdAt: at, taskIds: [] },
    ],
    decisions: [
      { id: 'D1', workId: 'work-1', stage: 'implement', taskId: 'CLI-1', what: 'Agent choice', why: 'w', ifWrong: 'low', author: 'agent', state: 'to-review', createdAt: at },
      { id: 'D2', workId: 'work-1', stage: 'design', what: 'Old choice', why: 'w', ifWrong: '', author: 'agent', state: 'replaced', createdAt: at },
      // The store records each answer as a decision of the user.
      { id: 'D3', workId: 'work-1', stage: 'design', what: 'User choice\nAnswer: 50', why: '', ifWrong: '', author: 'user', state: 'accepted', createdAt: at },
      { id: 'D4', workId: 'other', stage: 'design', what: 'Other work', why: 'w', ifWrong: '', author: 'user', state: 'accepted', createdAt: at },
    ],
    notDone: [{ id: 'N1', workId: 'work-1', stage: 'implement', what: 'Export', reason: 'Out of scope', resumeWhen: 'Asked', author: 'agent', createdAt: at }],
    includes: [],
    sessions: [],
    messages: [],
  }
}

function setup(current: WorkSession | null, data: WorkSnapshot = snapshot(), dbxEnabled = true) {
  const calls: Array<{ method: string; args: unknown[] }> = []
  const messages = [
    { id: 'm1', workspaceId: 'ws-api', tileId: 'tile-1', workId: 'work-1', text: 'P1: yes', createdAt: at },
    { id: 'm2', workspaceId: 'ws-api', tileId: 'tile-2', workId: 'work-1', text: 'For another', createdAt: at },
  ]
  const record = (method: string, result: unknown) => (...args: unknown[]): any => {
    calls.push({ method, args })
    return result
  }
  const store: WorkToolDependencies['store'] = {
    snapshot: () => data,
    getSession: () => current,
    pendingMessages: () => [...messages],
    markMessageDelivered: (id) => { messages.splice(messages.findIndex((entry) => entry.id === id), 1) },
    addQuestion: record('addQuestion', { id: 'P3' }),
    joinQuestion: record('joinQuestion', { id: 'P1' }),
    addDecision: record('addDecision', { id: 'D9' }),
    addNotDone: record('addNotDone', { id: 'N9' }),
    submitDesign: record('submitDesign', {}),
    submitTask: record('submitTask', { id: 'CLI-2' }),
    submitTrial: record('submitTrial', { id: 'CLI-2' }),
    submitReport: record('submitReport', { id: 'CLI-2', stage: current?.stage }),
  }
  const provider = createWorkToolProvider({
    store, getWorkspaces: async () => workspaces, getEnvironments: () => environments,
    isDbxEnabled: () => dbxEnabled,
  })
  return { provider, calls, messages, call: (name: string, args: Record<string, unknown> = {}) => provider.call(name, args, scope) }
}

const names = (current: WorkSession): string[] => setup(current).provider.definitions(scope).map((tool) => tool.name)

test('offers the tools of the stage, only to work sessions', async () => {
  const common = ['work_context', 'decisions_search', 'decision_record', 'ask_user', 'not_done_record']
  assert.deepEqual(names(session('design')), [...common, 'design_submit'])
  assert.deepEqual(names(session('implement', 'CLI-2')), [...common, 'task_submit'])
  assert.deepEqual(names(session('test', 'CLI-2')), [...common, 'check_submit'])
  assert.deepEqual(names(session('review', 'CLI-2')), [...common, 'check_submit'])

  const outside = setup(null)
  assert.equal(outside.provider.isAvailable(scope), false)
  assert.deepEqual(outside.provider.definitions(scope), [])
  assert.equal(outside.provider.instructions(scope), '')
  await assert.rejects(outside.call('work_context'), /no longer belongs/)
  await assert.rejects(setup(session('test', 'CLI-2')).call('task_submit'), /not available in the test stage/)
})

test('keeps the schemas closed and the instructions short enough for Claude', () => {
  for (const stage of ['design', 'implement', 'test', 'review'] as const) {
    const { provider } = setup(session(stage))
    for (const tool of provider.definitions(scope)) assert.equal(tool.inputSchema.additionalProperties, false)
    const instructions = provider.instructions(scope)
    assert.ok(instructions.includes('compacted'))
    // Claude cuts at 2 KB, and a bot session adds its own line first.
    assert.ok(Buffer.byteLength(instructions) < 1_900, `${stage}: ${Buffer.byteLength(instructions)}`)
  }
})

test('only an implementation stops for the answers it builds on', async () => {
  const question = { question: 'Q?', context: 'C', options: [] }
  const implementing = setup(session('implement', 'CLI-2'))
  assert.match(implementing.provider.instructions(scope), /Never build on an assumed answer/)
  for (const args of [question, { same_as: 'P1' }]) {
    assert.match(await implementing.call('ask_user', args), /end your turn without editing/)
  }
  for (const stage of ['design', 'test', 'review'] as const) {
    const { provider, call } = setup(session(stage, stage === 'design' ? undefined : 'CLI-2'))
    assert.doesNotMatch(provider.instructions(scope), /assumed answer/)
    assert.match(await call('ask_user', question), /Continue with everything that does not depend on it/)
  }
})

test('work_context gives a task what it needs', () => {
  const text = formatWorkContext(snapshot(), session('implement', 'CLI-2'), workspaces)

  for (const expected of [
    '# Work CLI: Clients', 'Stage: implement', 'Manage clients', 'Clients can be listed',
    'Api (id ws-api), where this session runs', 'Description CLI-2', 'Criterion CLI-2', 'test: It returns 500',
    'GET /clients', 'P1: Soft delete?', 'Recommended: yes', 'Your task waits for it',
    '- [user, design] User choice\n  Answer: 50', 'Export Reason: Out of scope Resume when: Asked',
    'CLI-1 Title CLI-1 [done]', 'tests pass',
  ]) {
    assert.ok(text.includes(expected), expected)
  }
  assert.ok(text.indexOf('User choice') < text.indexOf('Agent choice'))
  assert.equal(text.includes('Page size?'), false)
  assert.equal(text.includes('Old choice'), false)
  assert.equal(text.includes('Other work'), false)
  assert.equal(text.includes('Docs'), false)
})

test('work_context says which skipped items the user dismissed', () => {
  const data = snapshot()
  data.notDone[0]!.dismissedAt = at
  const text = formatWorkContext(data, session('implement', 'CLI-2'), workspaces)

  assert.ok(text.includes('Export Reason: Out of scope Dismissed by the user: do not work on it or record it again.'))
  assert.equal(text.includes('Resume when'), false)
})

test('work_context gives the design session the feedback, previous design and other workspaces', () => {
  const data = snapshot({
    status: 'changes-requested',
    feedback: 'Split the task',
    tasks: [{ number: 1, workspaceId: 'ws-web', title: 'Screen', description: 'List', criteria: [], dependsOn: [] }],
    missingWorkspaces: [{ workspaceId: 'ws-docs', reason: 'Manual', resolution: 'left-out' }],
  })
  const folders = workspaces.map((workspace) => ({ ...workspace, rootFolderPath: `/code/${workspace.id}` }))
  const text = formatWorkContext(data, session('design'), folders)

  for (const expected of ['Split the task', '1. [Web] Screen: List', 'Docs: Manual (user: left-out)', 'Docs (id ws-docs, folder /code/ws-docs)', 'GET /clients', 'The summary']) {
    assert.ok(text.includes(expected), expected)
  }
  assert.ok(text.includes('Web (id ws-web, folder /code/ws-web)'))
  // Task sessions stay in their own folder.
  assert.equal(formatWorkContext(data, session('implement', 'CLI-2'), folders).includes('/code/'), false)
  assert.equal(text.includes('Approved design'), false)
})

test('cuts a context that is too long and says so', () => {
  const text = formatWorkContext(snapshot({ contract: 'x'.repeat(50_000) }), session('implement', 'CLI-2'), workspaces)

  assert.equal(text.length, MAX_WORK_CONTEXT_LENGTH)
  assert.match(text, /\[Truncated:[^\]]+\]$/)
  assert.ok(text.includes('P1: Soft delete?'))
})

test('records decisions, skipped work and questions with the session as author', async () => {
  const current = session('implement', 'CLI-2')
  const { call, calls } = setup(current)

  assert.match(await call('decision_record', { what: ' Use uuid ', why: 'unique', if_wrong: 'migration' }), /D9/)
  assert.match(await call('not_done_record', { what: 'Export', reason: 'Later', resume_when: 'Asked' }), /N9/)
  assert.match(await call('ask_user', { question: 'Q?', context: 'C', options: ['a', 'b'], recommended: 'a' }), /P3/)
  assert.match(await call('ask_user', { same_as: 'P1' }), /P1/)

  assert.deepEqual(calls, [
    { method: 'addDecision', args: [current, { what: 'Use uuid', why: 'unique', ifWrong: 'migration' }] },
    { method: 'addNotDone', args: [current, { what: 'Export', reason: 'Later', resumeWhen: 'Asked' }] },
    { method: 'addQuestion', args: [current, { text: 'Q?', context: 'C', options: ['a', 'b'], recommended: 'a' }] },
    { method: 'joinQuestion', args: [current, 'P1'] },
  ])
})

test('rejects wrong arguments without touching the store', async () => {
  const { call, calls } = setup(session('implement', 'CLI-2'))

  await assert.rejects(call('decision_record', { what: 'x', why: 'y' }), /"if_wrong" is required/)
  await assert.rejects(call('ask_user', { question: 'Q?', context: 'C' }), /"options"/)
  await assert.rejects(call('ask_user', { same_as: 'P1', question: 'Q?' }), /not both/)
  await assert.rejects(call('task_submit', { evidence: ['x'], decisions: 'none' }), /"evidence\[0\]" must be an object/)
  await assert.rejects(call('task_submit', { evidence: [], decisions: 'maybe' }), /"recorded" or "none"/)
  assert.deepEqual(calls, [])
})

test('submits a task and appends the pending messages of this session once', async () => {
  const { call, calls, messages } = setup(session('implement', 'CLI-2'))

  const reply = await call('task_submit', { evidence: [{ criterion: 'c', evidence: 'e' }], decisions: 'recorded' })

  assert.match(reply, /Task CLI-2 submitted[\s\S]*Messages from Yira:\nP1: yes$/)
  assert.equal(reply.includes('For another'), false)
  assert.deepEqual(messages.map((entry) => entry.id), ['m2'])
  assert.deepEqual(calls[0].args[1], { evidence: [{ criterion: 'c', evidence: 'e' }], decisions: 'recorded' })
  assert.equal((await call('work_context')).includes('Messages from Yira'), false)
})

test('a rejected call still carries the pending messages', async () => {
  const { call } = setup(session('implement', 'CLI-2'))
  await assert.rejects(call('decision_record', {}), /"what" is required[\s\S]*P1: yes/)
})

test('submits a design with workspaces given by name or id', async () => {
  const current = session('design')
  const { call, calls } = setup(current)
  const item = { title: 'T', description: 'D', criteria: ['c'] }

  await call('design_submit', {
    summary: 'S',
    contract: '',
    tasks: [{ ...item, workspace: 'api' }, { ...item, workspace: 'ws-web', depends_on: [1] }],
    missing_workspaces: [{ workspace: 'DOCS', reason: 'Manual' }],
  })

  assert.deepEqual(calls[0].args[1], {
    summary: 'S',
    contract: '',
    tasks: [
      { ...item, number: 1, workspaceId: 'ws-api', dependsOn: [] },
      { ...item, number: 2, workspaceId: 'ws-web', dependsOn: [1] },
    ],
    missingWorkspaces: [{ workspaceId: 'ws-docs', reason: 'Manual' }],
  })
  const submit = (workspace: string) => call('design_submit', { summary: 'S', contract: 'C', tasks: [{ ...item, workspace }] })
  await assert.rejects(submit('Twin'), /ws-twin-1, ws-twin-2/)
  await assert.rejects(submit('Nope'), /No workspace is named "Nope"/)
  assert.equal(calls.length, 1)
})

function withPending(): WorkSnapshot {
  const data = snapshot()
  data.decisions.push(
    { id: 'D5', workId: 'other', stage: 'implement', what: 'Use uuid', why: 'Merging', ifWrong: '', author: 'user', state: 'accepted', createdAt: at, pendingAt: at },
    { id: 'D6', workId: 'other', stage: 'implement', what: 'Use int', why: 'w', ifWrong: '', author: 'agent', state: 'replaced', replacedBy: 'D5', createdAt: at },
  )
  data.notDone.push({ id: 'N2', workId: 'other', stage: 'implement', what: 'Import', reason: 'Later', resumeWhen: 'v2', author: 'agent', createdAt: at })
  data.includes = [{ entryId: 'D5', workId: 'work-1', reportedBy: 'CLI-1' }, { entryId: 'N2', workId: 'work-1' }]
  return data
}

test('work_context lists what the work takes up, with what each stage has to do about it', () => {
  const context = (stage: WorkStage, taskId?: string) => formatWorkContext(withPending(), session(stage, taskId), workspaces)
  const implement = context('implement', 'CLI-2')

  assert.ok(implement.includes([
    '## Pending items this work takes up',
    'If your task does any of these, pass its id in pending_done when you submit it.',
    '- [D5] Changed decision: Use uuid Before: Use int Why: Merging Reported done by CLI-1.',
    '- [N2] Left undone earlier: Import Reason: Later',
    '',
    '## Work criteria',
  ].join('\n')))
  assert.ok(implement.indexOf('## Objective') < implement.indexOf('## Pending items'))
  // A change nobody applied is not what the code does today.
  const chained = withPending()
  chained.decisions.push({ ...chained.decisions.find(({ id }) => id === 'D5')!, id: 'D7', what: 'Use ulid' })
  Object.assign(chained.decisions.find(({ id }) => id === 'D5')!, { state: 'replaced', replacedBy: 'D7' })
  chained.includes[0]!.entryId = 'D7'
  assert.match(formatWorkContext(chained, session('design'), workspaces), /Changed decision: Use ulid Before: Use int Why/)
  assert.match(context('design'), /takes up\nCover each of these with a task and quote its id/)
  assert.match(context('review', 'CLI-2'), /takes up\n- \[D5\]/)
  assert.equal(formatWorkContext(snapshot(), session('design'), workspaces).includes('Pending items'), false)
})

test('work_context says what another work applies and what the user will not change', () => {
  const data = snapshot()
  data.includes = [{ entryId: 'D1', workId: 'other' }, { entryId: 'N1', workId: 'other' }]
  data.decisions[2]!.dismissedAt = at
  const text = formatWorkContext(data, session('implement', 'CLI-2'), workspaces)

  assert.ok(text.includes('Agent choice Why: w Another work applies it: do not do it here.'))
  assert.ok(text.includes('Resume when: Asked Another work applies it: do not do it here.'))
  assert.ok(text.includes('Answer: 50 The user does not want the code changed for it.'))
})

test('task_submit passes how to try it and what only the user can judge, and work_context repeats both', async () => {
  const { call, calls } = setup(session('implement', 'CLI-2'))
  await call('task_submit', {
    evidence: [{ criterion: 'c', evidence: 'Jump twice', needs_user: true }, { criterion: 'd', evidence: 'e', needs_user: false }],
    how_to_try: 'Run it', decisions: 'none',
  })
  assert.deepEqual(calls[0].args[1], {
    evidence: [{ criterion: 'c', evidence: 'Jump twice', needsUser: true }, { criterion: 'd', evidence: 'e' }],
    howToTry: 'Run it', decisions: 'none',
  })

  const data = snapshot()
  Object.assign(data.tasks.find(({ id }) => id === 'CLI-2')!, calls[0].args[1], { stage: 'test' })
  const text = formatWorkContext(data, session('test', 'CLI-2'), workspaces)
  assert.match(text, /## How to try it\nRun it\n\n## Evidence submitted\n- c: Only the user can judge it\. Jump twice\n- d: e/)
})

test('task_submit passes the pending items the task did', async () => {
  const { call, calls } = setup(session('implement', 'CLI-2'))
  const input = { evidence: [{ criterion: 'c', evidence: 'e' }], decisions: 'none' }

  await assert.rejects(call('task_submit', { ...input, pending_done: 'D5' }), /"pending_done" is required and must be a list/)
  await assert.rejects(call('task_submit', { ...input, pending_done: [''] }), /"pending_done\[0\]"/)
  await assert.rejects(call('task_submit', { ...input, pending_done: Array(51).fill('D5') }), /at most 50/)
  assert.equal(calls.length, 0)
  await call('task_submit', { ...input, pending_done: [' D5 '] })
  assert.deepEqual(calls[0].args[1], { ...input, pendingDone: ['D5'] })
})

const on = (day: number) => `2026-12-0${day}T00:00:00.000Z`

/** The snapshot plus what a finished work settled in the workspace of the session. */
function withEarlier(): WorkSnapshot {
  const data = snapshot()
  data.works.push({ ...data.works[0]!, id: 'old', key: 'OLD', title: 'Importación', workspaceIds: ['ws-api'], phase: 'done' })
  data.tasks.push(task('OLD-1', { workId: 'old', title: 'Pantalla de búsqueda', stage: 'done' }))
  const settled = { workId: 'old', stage: 'implement', ifWrong: '', state: 'accepted' } as const
  data.decisions.push(
    { ...settled, id: 'E1', areas: [], what: 'Los borradores se guardan solos', why: 'Para no perder el formulario', author: 'user', createdAt: on(1), pendingAt: on(1) },
    { ...settled, id: 'E2', areas: ['ui', 'code'], taskId: 'OLD-1', what: 'El filtro ignora acentos', why: '', author: 'agent', createdAt: on(2) },
  )
  const out = { workId: 'old', stage: 'implement', author: 'agent' } as const
  data.notDone.push(
    { ...out, id: 'E3', what: 'Exportar a planilla', reason: 'Nadie lo pidió', resumeWhen: 'Lo piden', createdAt: on(3) },
    { ...out, id: 'E4', what: 'Imprimir el formulario', reason: 'No hace falta', resumeWhen: 'Nunca', createdAt: on(4), dismissedAt: on(4) },
  )
  return data
}

/** Without the messages that travel with the answer. */
const search = async (data: WorkSnapshot, query?: string, areas?: string[]) => (
  (await setup(session('implement', 'CLI-2'), data).provider.call('decisions_search', {
    ...(query === undefined ? {} : { query }),
    ...(areas === undefined ? {} : { areas }),
  }, scope)).split('\n\n---')[0]!
)

const foundIds = async (data: WorkSnapshot, query?: string, areas?: string[]) => (
  [...(await search(data, query, areas)).matchAll(/^- \[([\w-]+)\]/gm)].map((match) => match[1])
)

test('decisions_search gives one short line for each entry', async () => {
  const data = withEarlier()
  data.decisions.find(({ id }) => id === 'E2')!.link = { entryId: 'E1-of-another-work', relation: 'against' }

  assert.equal(await search(data, 'formulario borradores acentos planilla'), [
    '- [E1] User: Los borradores se guardan solos Why: Para no perder el formulario Not in the code yet.',
    '- [E3] Left out: Exportar a planilla Why: Nadie lo pidió',
    '- [E2] Agent: El filtro ignora acentos Goes against [E1-of-an].',
  ].join('\n'))
  assert.equal(await search(data, 'imprimir'), '- [E4] Dismissed by the user: Imprimir el formulario Why: No hace falta')
})

test('decisions_search filters by area, and words also reach what has none', async () => {
  const data = withEarlier()
  const [first] = data.decisions.filter(({ id }) => id === 'E2')
  data.decisions.push({ ...first!, id: 'E5', areas: ['data'], what: 'El formulario guarda en la base', createdAt: on(5) })

  assert.deepEqual(await foundIds(data, undefined, ['code', 'data']), ['E5', 'E2'])
  assert.deepEqual(await foundIds(data, undefined, ['ui']), ['E2'])
  // The general decision and the thing left out come by words, not by area.
  assert.deepEqual(await foundIds(data, 'formulario', ['data']), ['E5', 'E4', 'E1'])
  assert.deepEqual(await foundIds(data, 'formulario', ['ui']), ['E4', 'E1'])
  assert.deepEqual(await foundIds(data, 'borradores'), ['E1'])
  assert.deepEqual(await foundIds(data, 'acentos', ['data']), [])
  assert.match(await search(data, 'acentos', ['data']), /^Nothing earlier about that in those areas\. Try again without "areas"/)
  assert.equal(await search(data, undefined, ['infra']), 'Nothing earlier in those areas.')
})

test('decisions_search needs areas or words, and only known areas', async () => {
  const { call } = setup(session('implement', 'CLI-2'), withEarlier())

  await assert.rejects(call('decisions_search'), /Pass "areas", "query" or both/)
  await assert.rejects(call('decisions_search', { areas: [] }), /Pass "areas", "query" or both/)
  await assert.rejects(call('decisions_search', { areas: ['frontend'] }), /areas must list at most 2 of: ui, ux/)
  await assert.rejects(call('decisions_search', { areas: ['ui', 'ux', 'api'] }), /areas must list at most 2/)
})

test('decisions_search says whether a change of the user still has to reach the code', async () => {
  const data = withEarlier()
  const change = data.decisions.find(({ id }) => id === 'E1')!
  change.dismissedAt = on(5)
  assert.match(await search(data, 'borradores'), /Not in the code yet\. The user does not want the code changed for it\./)
  data.includes = [{ entryId: 'E1', workId: 'old' }]
  assert.match(await search(data, 'borradores'), /Not in the code yet.+ Another work takes it up: do not do it here\./)
  data.includes = [{ entryId: 'E1', workId: 'work-1' }]
  assert.match(await search(data, 'borradores'), /This work takes it up\./)
  data.includes = [{ entryId: 'E1', workId: 'old', doneAt: on(6) }]
  assert.equal((await search(data, 'borradores')).includes('in the code'), false)
})

test('decisions_search finds entries by any word, ignoring accents and plurals, best matches first', async () => {
  const data = withEarlier()

  assert.deepEqual(await foundIds(data, 'ACENTO'), ['E2'])
  assert.deepEqual(await foundIds(data, 'planillas'), ['E3'])
  assert.deepEqual(await foundIds(data, 'filtros exportares'), ['E3', 'E2'])
  // By the title of the task, and short words do not count next to longer ones.
  assert.deepEqual(await foundIds(data, 'la busqueda de'), ['E2'])
  // One matching word is enough; the latest first.
  assert.deepEqual(await foundIds(data, 'formulario'), ['E4', 'E1'])
  // Far behind the best match, an entry is dropped.
  assert.deepEqual(await foundIds(data, 'formulario, borradores'), ['E1'])
  assert.deepEqual(await foundIds(data, 'a'), ['E4', 'E3', 'E2', 'E1'])
  assert.match(await search(data, 'zzz'), /^Nothing earlier about that\. Try other words/)
  assert.match(await search(snapshot(), 'zzz'), /^No other work has decided or left out anything/)
})

test('decisions_search puts an uncommon word before one that many entries have', async () => {
  const data = withEarlier()
  const [entry] = data.notDone.slice(-1)
  data.notDone.push(...Array.from({ length: 10 }, (_, index) => (
    { ...entry!, id: `M${index}`, what: `El color del tema ${index}`, createdAt: on(5) }
  )))

  // The common word scores under half of the uncommon one.
  assert.deepEqual(await foundIds(data, 'color filtro'), ['E2'])
})

test('decisions_search lists the general decisions and keeps the answer of a long question', async () => {
  const data = withEarlier()
  data.decisions.push({
    ...data.decisions.at(-1)!, id: 'E9', taskId: undefined, author: 'user', areas: [],
    what: `${'Long question '.repeat(60)}\nAnswer: Only name and province`, why: '',
  })
  const general = data.decisions.filter(({ workId, areas }) => workId === 'old' && areas?.length === 0).map(({ id }) => id)

  assert.deepEqual((await foundIds(data, undefined, ['general'])).sort(), general.sort())
  assert.ok((await foundIds(data, undefined, ['general', 'ui'])).length >= general.length)
  await assert.rejects(search(data, undefined, ['general', 'nope']), /areas must list/)
  assert.match(await search(data, 'province'), /…\n  Answer: Only name and province/)
})

test('decisions_search limits how many results it gives and how long they are', async () => {
  const data = withEarlier()
  const [entry] = data.notDone.slice(-1)
  data.decisions = []
  data.notDone = Array.from({ length: MAX_SEARCH_RESULTS + 3 }, (_, index) => ({ ...entry!, id: `M${index}` }))
  const reply = await search(data, 'formulario')

  assert.match(reply, /^3 more not shown: use more specific words\.\n/)
  assert.equal(reply.match(/^- \[/gm)!.length, MAX_SEARCH_RESULTS)

  data.notDone = data.notDone.map((item) => ({ ...item, what: 'formulario '.repeat(300), reason: 'y'.repeat(900) }))
  const long = await search(data, 'formulario')
  const lines = long.split('\n').slice(1)
  assert.ok(long.length <= MAX_SEARCH_LENGTH, String(long.length))
  assert.equal(lines.length, 4)
  assert.match(long, /^7 more not shown/)
  // Whole lines only, each text cut on its own.
  for (const line of lines) assert.match(line, /^- \[M\d\] Dismissed by the user: .{399}… Why: y{399}…$/)
})

test('decision_record says what it follows or goes against', async () => {
  const current = session('implement', 'CLI-2')
  const { call, calls } = setup(current)
  const input = { what: 'w', why: 'y', if_wrong: 'i' }
  const stored = { what: 'w', why: 'y', ifWrong: 'i' }

  assert.match(await call('decision_record', { ...input, follows: 'E1' }), /^Decision D9 recorded\. It stays in this task\.\n/)
  assert.match(await call('decision_record', { ...input, goes_against: 'E2' }), /next to the earlier one/)
  await assert.rejects(call('decision_record', { ...input, follows: 'E1', goes_against: 'E2' }), /not both/)
  assert.deepEqual(calls.map(({ args }) => args[1]), [
    { ...stored, link: { entryId: 'E1', relation: 'follows' } },
    { ...stored, link: { entryId: 'E2', relation: 'against' } },
  ])
})

test('says what each area covers once, in decision_record', () => {
  const definitions = setup(session('design')).provider.definitions(scope)
  assert.equal(JSON.stringify(definitions).split('steps, notices, confirmations').length, 2)
  for (const name of ['decision_record', 'ask_user', 'decisions_search']) {
    const schema = definitions.find((tool) => tool.name === name)!.inputSchema as { properties: { areas: any } }
    assert.equal(schema.properties.areas.maxItems, 2, name)
    assert.equal(schema.properties.areas.items.enum.includes('general'), name === 'decisions_search', name)
  }
})

test('decision_record and ask_user pass the areas on', async () => {
  const current = session('implement', 'CLI-2')
  const calls: unknown[] = []
  const { provider } = setup(current)
  const store: WorkToolDependencies['store'] = {
    snapshot,
    getSession: () => current,
    pendingMessages: () => [],
    markMessageDelivered: () => {},
    addQuestion: (_, input) => { calls.push(input); return { id: 'P3' } as never },
    joinQuestion: () => ({ id: 'P1' }) as never,
    addDecision: (_, input) => { calls.push(input); return { id: 'D9', areas: input.areas } as never },
    addNotDone: () => ({}) as never,
    submitDesign: () => ({}) as never,
    submitTask: () => ({}) as never,
    submitTrial: () => ({}) as never,
    submitReport: () => ({}) as never,
  }
  const recording = createWorkToolProvider({ store, getWorkspaces: async () => workspaces })

  assert.equal(
    await recording.call('decision_record', { what: 'w', why: 'y', if_wrong: 'i', areas: ['ui', 'ux', 'ui'] }, scope),
    'Decision D9 recorded under ui, ux.',
  )
  await recording.call('ask_user', { question: 'Q?', context: 'C', options: [], areas: ['data'] }, scope)
  await recording.call('ask_user', { question: 'Q?', context: 'C', options: [], areas: [] }, scope)
  assert.deepEqual(calls, [
    { what: 'w', why: 'y', ifWrong: 'i', areas: ['ui', 'ux'] },
    { text: 'Q?', context: 'C', options: [], areas: ['data'] },
    { text: 'Q?', context: 'C', options: [] },
  ])
  await assert.rejects(
    provider.call('decision_record', { what: 'w', why: 'y', if_wrong: 'i', areas: ['frontend'] }, scope),
    /areas must list at most 2 of/,
  )
})

test('work_context gives a task the decisions and skipped items that concern it', () => {
  const data = snapshot()
  data.tasks.push(task('CLI-3'), task('CLI-4', { dependsOn: ['CLI-2'] }))
  const [base] = data.decisions
  data.decisions = [
    { ...base!, id: 'own', taskId: 'CLI-2', what: 'Own detail' },
    { ...base!, id: 'dependency', taskId: 'CLI-1', what: 'Dependency detail' },
    { ...base!, id: 'whole', taskId: undefined, stage: 'design', what: 'Design detail' },
    { ...base!, id: 'shared', taskId: 'CLI-3', what: 'Shared rule', areas: ['ui', 'ux'] },
    { ...base!, id: 'general', taskId: 'CLI-3', what: 'General rule', areas: [] },
    { ...base!, id: 'other', taskId: 'CLI-3', what: 'Other detail' },
    { ...base!, id: 'later', taskId: 'CLI-4', what: 'Later detail' },
  ]
  const [skipped] = data.notDone
  data.notDone = [
    { ...skipped!, id: 'whole-skip', what: 'Whole skip' },
    { ...skipped!, id: 'dependency-skip', taskId: 'CLI-1', what: 'Dependency skip' },
    { ...skipped!, id: 'other-skip', taskId: 'CLI-3', what: 'Other skip' },
  ]
  const text = formatWorkContext(data, session('implement', 'CLI-2'), workspaces)

  for (const expected of ['Own detail', 'Dependency detail', 'Design detail', '[agent, CLI-3, ui, ux] Shared rule', '[agent, CLI-3] General rule', 'Whole skip', 'Dependency skip']) {
    assert.ok(text.includes(expected), expected)
  }
  for (const hidden of ['Other detail', 'Later detail', 'Other skip', 'If wrong']) {
    assert.equal(text.includes(hidden), false, hidden)
  }
  assert.ok(text.includes('General rule Why: w\n2 more are details of other tasks.\n\n## Not done'))
  assert.ok(text.includes('Dependency skip Reason: Out of scope Resume when: Asked\n1 more is a detail of another task.'))

  const designing = formatWorkContext(data, session('design'), workspaces)
  for (const expected of ['Other detail', 'Later detail', 'Other skip']) assert.ok(designing.includes(expected), expected)
  assert.equal(designing.includes('details of other tasks'), false)
  assert.equal(designing.includes('If wrong'), false)
})

test('work_context does not repeat the objective or the criteria in the task', () => {
  const data = snapshot()
  Object.assign(data.tasks[1]!, { description: 'Manage clients', criteria: ['Clients can be listed'] })
  const text = formatWorkContext(data, session('implement', 'CLI-2'), workspaces)

  assert.equal(text.split('Manage clients').length, 2)
  assert.equal(text.split('Clients can be listed').length, 2)
  assert.equal(text.includes('## Work criteria'), false)
  assert.ok(text.includes('## Task CLI-2: Title CLI-2\n\n## Acceptance criteria\n- Clients can be listed'))
  assert.equal(text.includes('Approved design: summary'), false)
  assert.ok(text.includes('## Approved design: contract\nGET /clients'))
})

test('work_context counts the decisions of other works by area and says what a decision follows or goes against', () => {
  const context = (data: WorkSnapshot) => formatWorkContext(data, session('implement', 'CLI-2'), workspaces)
  const data = withEarlier()
  data.decisions[0]!.link = { entryId: 'E1', relation: 'against' }
  data.decisions[2]!.link = { entryId: 'E3', relation: 'follows' }
  const text = context(data)

  assert.ok(text.includes([
    '## Earlier decisions in these workspaces',
    'Other works settled decisions about: ui (1), code (1), general (1). Look them up with decisions_search before you decide about one of these.',
  ].join('\n')))
  assert.ok(text.indexOf('## Workspaces of this work') < text.indexOf('## Earlier decisions'))
  assert.ok(text.includes('Agent choice Why: w Goes against an earlier decision: Los borradores se guardan solos.'))
  assert.ok(text.includes('Answer: 50 Follows something left out: Exportar a planilla.'))

  data.decisions.find(({ id }) => id === 'E1')!.state = 'replaced'
  assert.equal(context(data).includes('Goes against'), false)
  data.decisions.find(({ id }) => id === 'E1')!.state = 'accepted'

  const draft = data.decisions.find(({ id }) => id === 'E1')!
  data.decisions.push(
    { ...draft, id: 'E5' },
    { ...draft, id: 'E6' },
    { ...draft, id: 'E7', areas: ['data', 'code'] },
    { ...draft, id: 'E8', areas: ['data'] },
    { ...draft, id: 'E9', areas: ['data'] },
  )
  // By amount and then by the order of the list, with the general ones last.
  assert.ok(context(data).includes('about: data (3), code (2), ui (1), general (3). Look'))

  data.decisions = data.decisions.filter((decision) => decision.workId !== 'old')
  assert.equal(context(data).includes('Earlier decisions'), false)
})

const trial = (environmentId = 'env-a'): WorkSession => ({ ...session('test', 'CLI-2'), environmentId })

/** The snapshot of a work with two environments and what the design found for the second task. */
function withEnvironments(): WorkSnapshot {
  const data = snapshot()
  data.works[0]!.environmentIds = ['env-a', 'env-b']
  data.tasks[1]!.data = [
    { environmentId: 'env-a', found: true, detail: 'Client 42 has two addresses' },
    { environmentId: 'env-b', found: false, detail: 'Create one with two addresses' },
  ]
  return data
}

const toolOf = (current: WorkSession, data: WorkSnapshot, name: string) => (
  setup(current, data).provider.definitions(scope).find((tool) => tool.name === name)
)

test('asks for design data only with environments, and for a result only from a test of one', async () => {
  const dataSchema = (data: WorkSnapshot) => (
    (toolOf(session('design'), data, 'design_submit')!.inputSchema as { properties: any })
      .properties.tasks.items.properties.data
  )
  assert.equal(dataSchema(snapshot()), undefined)
  assert.equal(dataSchema(withEnvironments()).items.additionalProperties, false)
  const withoutDbx = setup(session('design'), withEnvironments(), false).provider.definitions(scope)
  assert.equal(JSON.stringify(withoutDbx).includes('What each environment has'), false)

  assert.ok(toolOf(trial(), withEnvironments(), 'test_submit'))
  assert.equal(names(session('test', 'CLI-2')).includes('test_submit'), false)
  await assert.rejects(setup(session('test', 'CLI-2')).call('test_submit'), /not available in the test stage/)

  const instructions = setup(trial()).provider.instructions(scope)
  assert.ok(instructions.includes('Finish with test_submit.'))
  assert.equal(instructions.includes('check_submit'), false)
  assert.ok(Buffer.byteLength(instructions) < 1_900)
  assert.ok(setup(session('test', 'CLI-2')).provider.instructions(scope).includes('Finish with check_submit.'))
})

test('offers check_submit only to a review and to a test without environment', async () => {
  for (const current of [session('test', 'CLI-2'), session('review', 'CLI-2')]) {
    assert.ok(names(current).includes('check_submit'), current.stage)
    assert.ok(setup(current).provider.instructions(scope).includes('Finish with check_submit.'))
  }
  for (const current of [session('design'), session('implement', 'CLI-2'), trial()]) {
    assert.equal(names(current).includes('check_submit'), false, current.stage)
    await assert.rejects(setup(current).call('check_submit'), /not available/)
  }
})

test('check_submit sends the report and says what happens to the task', async () => {
  const { call, calls } = setup(session('review', 'CLI-2'))
  const result = { outcome: 'note', subject: ' Naming ', detail: 'list.ts:3' }

  await assert.rejects(call('check_submit', { results: [result] }), /"summary" is required/)
  await assert.rejects(call('check_submit', { summary: 's', results: [{ ...result, outcome: 'ok' }] }), /"results\[0\]\.outcome"/)
  await assert.rejects(call('check_submit', { summary: 's', results: [{ outcome: 'note', subject: 'x' }] }), /"results\[0\]\.detail"/)
  assert.equal(calls.length, 0)
  assert.match(
    await call('check_submit', { summary: ' Fine ', results: [result] }),
    /^Report of CLI-2 recorded\. The user decides if it passes; do not close it\./,
  )
  assert.deepEqual(calls[0]!.args[1], { summary: 'Fine', results: [{ ...result, subject: 'Naming' }] })

  const current = session('test', 'CLI-2')
  for (const failedRounds of [1, 2]) {
    const back = task('CLI-2', { failedRounds })
    const provider = createWorkToolProvider({
      store: {
        snapshot,
        getSession: () => current,
        pendingMessages: () => [],
        submitReport: () => back,
      } as unknown as WorkToolDependencies['store'],
      getWorkspaces: async () => workspaces,
    })
    assert.equal(
      await provider.call('check_submit', { summary: 's', results: [result] }, scope),
      'CLI-2 goes back to implement with your findings.'
      + (failedRounds === 2 ? ' It is stopped after failed rounds and waits for the user.' : ''),
    )
  }
})

test('work_context repeats the findings of a report and shows the one waiting to who checks', () => {
  const data = snapshot()
  const results = [
    { outcome: 'passed' as const, subject: 'Lists', detail: 'Ran it' },
    { outcome: 'failed' as const, subject: 'Crashes', detail: 'list.ts:12' },
    { outcome: 'note' as const, subject: 'Slow', detail: 'A while' },
  ]
  const report = { summary: 'It crashes', results, provider: 'claude' as const, at }
  data.tasks[1]!.rounds = [{ stage: 'test', passed: false, note: 'It crashes', at, report }]
  assert.ok(formatWorkContext(data, session('implement', 'CLI-2'), workspaces).includes(
    '## Failed rounds\n- test: It crashes\n  failed: Crashes\n    list.ts:12\n  note: Slow\n    A while',
  ))

  data.tasks[1]!.report = { ...report, summary: 'Looks fine' }
  const waiting = '## Report waiting for the user\nLooks fine\n- passed: Lists\n    Ran it'
  for (const current of [session('test', 'CLI-2'), session('review', 'CLI-2')]) {
    assert.ok(formatWorkContext(data, current, workspaces).includes(waiting), current.stage)
  }
  assert.equal(formatWorkContext(data, session('implement', 'CLI-2'), workspaces).includes('Report waiting'), false)
})

test('work_context gives design and implementation every environment of the work', () => {
  const context = (current: WorkSession, data = withEnvironments()) => (
    formatWorkContext(data, current, workspaces, environments, true)
  )
  const listed = '## Environments\n- Client A\n- Client B\nEach one is the DBX connection with that name. Query them'

  const designing = context(session('design'))
  assert.ok(designing.includes(listed))
  assert.ok(designing.includes('found false'))
  assert.equal(designing.includes('Client C'), false)

  const implementing = context(session('implement', 'CLI-2'))
  assert.ok(implementing.includes(listed))
  assert.equal(implementing.includes('found false'), false)
  assert.ok(implementing.includes([
    '## What the design found per environment',
    '- Client A: There is a case. Client 42 has two addresses',
    '- Client B: No case. Create one with two addresses',
  ].join('\n')))

  const gone = withEnvironments()
  gone.works[0]!.environmentIds = ['env-gone']
  assert.ok(context(session('design'), gone).includes('- env-gone: this environment no longer exists.'))
  assert.equal(context(session('review', 'CLI-2')).includes('## Environment'), false)
  assert.equal(context(session('test', 'CLI-2')).includes('## Environment'), false)
  assert.equal(context(session('implement', 'CLI-2'), snapshot()).includes('## Environment'), false)
})

test('work_context gives a test only its environment, also one that is not of the work', () => {
  const data = withEnvironments()
  const own = formatWorkContext(data, trial('env-b'), workspaces, environments, true)
  for (const expected of [
    '## Environment of this test\nClient B\nIts database is the DBX connection', 'do not modify it', 'not-tried', 'test_submit',
    'What the design found here: No case. Create one with two addresses',
  ]) {
    assert.ok(own.includes(expected), expected)
  }
  assert.equal(own.includes('Client A'), false)
  assert.equal(own.includes('## Environments'), false)

  const withoutDbx = formatWorkContext(data, trial('env-b'), workspaces, environments)
  assert.ok(withoutDbx.includes('## Environment of this test\nClient B\nThe code is your own copy'))
  assert.equal(formatWorkContext(data, session('design'), workspaces, environments).includes('## Environments'), false)

  const other = formatWorkContext(data, trial('env-c'), workspaces, environments, true)
  assert.ok(other.includes('Client C\nIts database'))
  assert.equal(other.includes('What the design found'), false)
  assert.ok(formatWorkContext(data, trial('env-gone'), workspaces).includes('env-gone: this environment no longer exists.'))
})

test('work_context repeats each result of a failed round and the data of the previous design', () => {
  const data = withEnvironments()
  data.tasks[1]!.rounds = [{
    stage: 'test', passed: false, note: '', at,
    trials: [
      { environmentId: 'env-a', environmentName: 'Client A', outcome: 'failed', detail: 'Empty list', at },
      { environmentId: 'env-c', environmentName: 'Client C', outcome: 'not-tried', detail: 'No access', at },
    ],
  }]
  assert.ok(formatWorkContext(data, session('implement', 'CLI-2'), workspaces, environments).includes(
    '## Failed rounds\n- test:\n  Client A: failed. Empty list\n  Client C: not tried. No access',
  ))

  data.works[0]!.design.tasks = [{
    number: 1, workspaceId: 'ws-web', title: 'Screen', description: 'List', criteria: [], dependsOn: [],
    data: data.tasks[1]!.data!,
  }]
  assert.ok(formatWorkContext(data, session('design'), workspaces, environments).includes(
    '1. [Web] Screen: List\n   - Client A: There is a case. Client 42 has two addresses\n   - Client B: No case.',
  ))
})

test('design_submit takes the environment of each data by name or id', async () => {
  const { call, calls } = setup(session('design'), withEnvironments())
  const submit = (data: unknown) => call('design_submit', {
    summary: 's', contract: '', tasks: [{ workspace: 'Api', title: 't', description: 'd', criteria: ['c'], data }],
  })

  await assert.rejects(
    submit([{ environment: 'Client C', found: true, detail: 'x' }]),
    /No environment of this work is named "Client C"\. Environments: Client A \(id env-a\), Client B \(id env-b\)\./,
  )
  await assert.rejects(submit([{ environment: 'env-a', found: 'yes', detail: 'x' }]), /"tasks\[0\]\.data\[0\]\.found"/)
  await assert.rejects(submit([{ environment: 'env-a', found: true }]), /"tasks\[0\]\.data\[0\]\.detail"/)
  assert.equal(calls.length, 0)

  await submit([{ environment: 'client a', found: true, detail: ' x ' }, { environment: 'env-b', found: false, detail: 'y' }])
  assert.deepEqual((calls[0]!.args[1] as { tasks: Array<{ data: unknown }> }).tasks[0]!.data, [
    { environmentId: 'env-a', found: true, detail: 'x' },
    { environmentId: 'env-b', found: false, detail: 'y' },
  ])

  await assert.rejects(
    setup(session('design')).call('design_submit', {
      summary: 's', contract: '', tasks: [{ workspace: 'Api', title: 't', description: 'd', criteria: ['c'], data: [{ environment: 'Client A', found: true, detail: 'x' }] }],
    }),
    /no environments: leave out "data"/,
  )
})

test('test_submit records the result under the name of the environment of the session', async () => {
  const { call, calls } = setup(trial('env-c'), withEnvironments())

  await assert.rejects(call('test_submit', { outcome: 'ok', detail: 'd' }), /"outcome" must be/)
  await assert.rejects(call('test_submit', { outcome: 'passed' }), /"detail" is required/)
  assert.match(await call('test_submit', { outcome: 'passed', detail: ' Ran it ' }), /^Result of CLI-2 in Client C recorded\./)
  assert.deepEqual(calls.map(({ args }) => args[1]), [{ environmentName: 'Client C', outcome: 'passed', detail: 'Ran it' }])

  const gone = setup(trial('env-gone'))
  await gone.call('test_submit', { outcome: 'not-tried', detail: 'd' })
  assert.equal((gone.calls[0]!.args[1] as { environmentName: string }).environmentName, 'env-gone')
})

test('work_context lists the images of the work in every stage', () => {
  const data = snapshot()
  data.works[0]!.images = [{ number: 1, path: '/images/work-1/a.png' }, { number: 3, path: '/images/work-1/b.jpg' }]
  const listed = '- [Image #1]: /images/work-1/a.png\n- [Image #3]: /images/work-1/b.jpg'
  const cite = 'Cite them as [Image #n] in the tasks that need them.'

  const designing = formatWorkContext(data, session('design'), workspaces)
  assert.ok(designing.includes(
    `## Objective\nManage clients\n\n## Images\nOpen the ones your task needs.\n${cite}\n${listed}`,
  ))

  for (const stage of ['implement', 'test', 'review'] as const) {
    const text = formatWorkContext(data, session(stage, 'CLI-2'), workspaces)
    assert.ok(text.includes(`## Images\nOpen the ones your task needs.\n${listed}`), stage)
    assert.equal(text.includes(cite), false)
  }

  for (const current of [session('design'), session('implement', 'CLI-2')]) {
    assert.equal(formatWorkContext(snapshot(), current, workspaces).includes('## Images'), false)
  }
})
