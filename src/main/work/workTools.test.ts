import assert from 'node:assert/strict'
import test from 'node:test'

import type { Work, WorkSession, WorkSnapshot, WorkStage, WorkTask } from '@shared/work'

import {
  createWorkToolProvider,
  formatWorkContext,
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

function setup(current: WorkSession | null, data: WorkSnapshot = snapshot()) {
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
  }
  const provider = createWorkToolProvider({ store, getWorkspaces: async () => workspaces })
  return { provider, calls, messages, call: (name: string, args: Record<string, unknown> = {}) => provider.call(name, args, scope) }
}

const names = (current: WorkSession): string[] => setup(current).provider.definitions(scope).map((tool) => tool.name)

test('offers the tools of the stage, only to work sessions', async () => {
  const common = ['work_context', 'decisions_search', 'decision_record', 'ask_user', 'not_done_record']
  assert.deepEqual(names(session('design')), [...common, 'design_submit'])
  assert.deepEqual(names(session('implement', 'CLI-2')), [...common, 'task_submit'])
  assert.deepEqual(names(session('test', 'CLI-2')), common)
  assert.deepEqual(names(session('review', 'CLI-2')), common)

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

test('work_context gives a task what it needs', () => {
  const text = formatWorkContext(snapshot(), session('implement', 'CLI-2'), workspaces)

  for (const expected of [
    '# Work CLI: Clients', 'Stage: implement', 'Manage clients', 'Clients can be listed',
    'Api (id ws-api), where this session runs', 'Description CLI-2', 'Criterion CLI-2', 'test: It returns 500',
    'GET /clients', 'The summary', 'P1: Soft delete?', 'Recommended: yes', 'Your task waits for it',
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

  for (const expected of ['Split the task', '1. [Web] Screen: List', 'Docs: Manual (user: left-out)', 'Docs (id ws-docs, folder /code/ws-docs)', 'GET /clients']) {
    assert.ok(text.includes(expected), expected)
  }
  assert.ok(text.includes('Web (id ws-web, folder /code/ws-web)'))
  // Task sessions stay in their own folder.
  assert.equal(formatWorkContext(data, session('implement', 'CLI-2'), folders).includes('/code/'), false)
  assert.equal(text.includes('Approved design'), false)
})

test('cuts a context that is too long and says so', () => {
  const text = formatWorkContext(snapshot({ summary: 'x'.repeat(50_000) }), session('implement', 'CLI-2'), workspaces)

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

  assert.ok(text.includes('Agent choice Why: w If wrong: low Another work applies it: do not do it here.'))
  assert.ok(text.includes('Resume when: Asked Another work applies it: do not do it here.'))
  assert.ok(text.includes('Answer: 50 The user does not want the code changed for it.'))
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
    { ...settled, id: 'E1', what: 'Los borradores se guardan solos', why: 'Para no perder el formulario', author: 'user', createdAt: on(1), pendingAt: on(1) },
    { ...settled, id: 'E2', taskId: 'OLD-1', what: 'El filtro ignora acentos', why: '', author: 'agent', createdAt: on(2) },
  )
  const out = { workId: 'old', stage: 'implement', author: 'agent' } as const
  data.notDone.push(
    { ...out, id: 'E3', what: 'Exportar a planilla', reason: 'Nadie lo pidió', resumeWhen: 'Lo piden', createdAt: on(3) },
    { ...out, id: 'E4', what: 'Imprimir el formulario', reason: 'No hace falta', resumeWhen: 'Nunca', createdAt: on(4), dismissedAt: on(4) },
  )
  return data
}

const search = (data: WorkSnapshot, query?: string) => (
  setup(session('implement', 'CLI-2'), data).provider.call('decisions_search', query === undefined ? {} : { query }, scope)
)

const foundIds = async (data: WorkSnapshot, query: string) => (
  [...(await search(data, query)).matchAll(/^- \[(\w+)\]/gm)].map((match) => match[1])
)

test('decisions_search lists what other works settled, latest first, with where it comes from', async () => {
  const [reply] = (await search(withEarlier())).split('\n\n---')

  assert.equal(reply, [
    '- [E4] Dismissed by the user: Imprimir el formulario Reason: No hace falta From Importación (Api).',
    '- [E3] Left out: Exportar a planilla Reason: Nadie lo pidió Resume when: Lo piden From Importación (Api).',
    '- [E2] Decision of an agent, accepted by the user: El filtro ignora acentos From OLD-1: Pantalla de búsqueda (Api).',
    '- [E1] Decision of the user: Los borradores se guardan solos Why: Para no perder el formulario From Importación (Api). Not in the code yet.',
  ].join('\n'))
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
  // One matching word is enough; more words go first, then the latest.
  assert.deepEqual(await foundIds(data, 'formulario, borradores'), ['E1', 'E4'])
  assert.deepEqual(await foundIds(data, 'a'), ['E4', 'E3', 'E2', 'E1'])
  assert.match(await search(data, 'zzz'), /^Nothing earlier about that\. Call decisions_search without a query/)
  assert.match(await search(snapshot()), /^No other work has decided or left out anything/)
})

test('decisions_search puts an uncommon word before one that many entries have', async () => {
  const data = withEarlier()
  const [entry] = data.notDone.slice(-1)
  data.notDone.push(...Array.from({ length: 10 }, (_, index) => (
    { ...entry!, id: `M${index}`, what: `El color del tema ${index}`, createdAt: on(5) }
  )))

  const ids = await foundIds(data, 'formato del filtro')
  assert.equal(ids[0], 'E2')
  assert.equal(ids.length, 11)
})

test('decisions_search limits how many results it gives and how long they are', async () => {
  const data = withEarlier()
  const [entry] = data.notDone.slice(-1)
  data.notDone = Array.from({ length: MAX_SEARCH_RESULTS + 1 }, (_, index) => ({ ...entry!, id: `M${index}` }))
  const reply = await search(data)

  assert.match(reply, /^3 more not shown: narrow the search/)
  assert.equal(reply.match(/^- \[/gm)!.length, MAX_SEARCH_RESULTS)

  data.notDone = data.notDone.map((item) => ({ ...item, what: 'x'.repeat(4_000) }))
  const long = (await search(data)).split('\n\n---')[0]!
  assert.equal(long.length, MAX_WORK_CONTEXT_LENGTH)
  assert.match(long, /\[Truncated:[^\]]+\]$/)
})

test('decision_record says what it follows or goes against', async () => {
  const current = session('implement', 'CLI-2')
  const { call, calls } = setup(current)
  const input = { what: 'w', why: 'y', if_wrong: 'i' }
  const stored = { what: 'w', why: 'y', ifWrong: 'i' }

  assert.match(await call('decision_record', { ...input, follows: 'E1' }), /^Decision D9 recorded\.\n/)
  assert.match(await call('decision_record', { ...input, goes_against: 'E2' }), /next to the earlier one/)
  await assert.rejects(call('decision_record', { ...input, follows: 'E1', goes_against: 'E2' }), /not both/)
  assert.deepEqual(calls.map(({ args }) => args[1]), [
    { ...stored, link: { entryId: 'E1', relation: 'follows' } },
    { ...stored, link: { entryId: 'E2', relation: 'against' } },
  ])
})

test('work_context counts what other works settled and says what a decision follows or goes against', () => {
  const context = (data: WorkSnapshot) => formatWorkContext(data, session('implement', 'CLI-2'), workspaces)
  const data = withEarlier()
  data.decisions[0]!.link = { entryId: 'E1', relation: 'against' }
  data.decisions[2]!.link = { entryId: 'E3', relation: 'follows' }
  const text = context(data)

  assert.ok(text.includes([
    '## Earlier decisions in these workspaces',
    'Other works settled 2 decisions and 2 things left out. They still stand. Before you decide about a subject, look it up with decisions_search.',
  ].join('\n')))
  assert.ok(text.indexOf('## Workspaces of this work') < text.indexOf('## Earlier decisions'))
  assert.ok(text.includes('If wrong: low Goes against an earlier decision: Los borradores se guardan solos.'))
  assert.ok(text.includes('Answer: 50 Follows something left out: Exportar a planilla.'))

  data.decisions.find(({ id }) => id === 'E1')!.state = 'replaced'
  assert.equal(context(data).includes('Goes against'), false)
  data.decisions.find(({ id }) => id === 'E1')!.state = 'accepted'

  data.decisions = data.decisions.filter(({ id }) => id !== 'E2')
  data.notDone = data.notDone.filter(({ id }) => id !== 'E3' && id !== 'E4')
  assert.match(context(data), /Other works settled 1 decision\. It still stands\./)
  assert.equal(context(snapshot()).includes('Earlier decisions'), false)
})
