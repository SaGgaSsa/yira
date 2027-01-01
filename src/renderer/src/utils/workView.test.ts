import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentActiveSession } from '@shared/types'
import {
  EMPTY_WORK_SNAPSHOT,
  decisionFollowUp,
  type Work,
  type WorkDecision,
  type WorkNotDone,
  type WorkSnapshot,
  type WorkTask,
} from '@shared/work'
import {
  MESSAGE_GRACE_MS,
  approvalBlocker,
  changedAndLeftOut,
  errorText,
  filterEntries,
  filterFinishedWorks,
  filterPending,
  liveWorkSessions,
  pendingEntries,
  searchEntries,
  showPending,
  startBlocker,
  taskRound,
  taskStatus,
  undeliveredMessages,
  workSessionPlaces,
} from './workView'

const task: WorkTask = {
  id: 'CLI-2', workId: 'w', workspaceId: 'web', title: 'Form', description: '', criteria: [], dependsOn: ['CLI-1'],
  stage: 'implement', evidence: [], rounds: [], failedRounds: 0, createdAt: '', updatedAt: '',
}

const live = (tileId: string, status: AgentActiveSession['status']): AgentActiveSession => ({
  sessionId: tileId, tileId, workspaceId: 'web', provider: 'claude', status, startedAt: '', lastActivityAt: '',
})

const snapshot: WorkSnapshot = {
  ...EMPTY_WORK_SNAPSHOT,
  tasks: [{ ...task, id: 'CLI-1', dependsOn: [] }, task],
  sessions: [
    { tileId: 'old', workspaceId: 'web', provider: 'claude', workId: 'w', taskId: 'CLI-2', stage: 'implement', openedAt: '1' },
    { tileId: 'new', workspaceId: 'web', provider: 'claude', workId: 'w', taskId: 'CLI-2', stage: 'implement', openedAt: '2' },
    { tileId: 'design', workspaceId: 'web', provider: 'claude', workId: 'w', stage: 'design', openedAt: '3' },
  ],
}

test('keeps only live sessions, latest first, and separates the design one', () => {
  const sessions = [live('old', 'working'), live('new', 'exited'), live('design', 'done')]
  assert.deepEqual(liveWorkSessions(snapshot, sessions, 'w', 'CLI-2').map(({ record }) => record.tileId), ['old'])
  assert.deepEqual(liveWorkSessions(snapshot, sessions, 'w').map(({ record }) => record.tileId), ['design'])
  assert.equal(liveWorkSessions(snapshot, [{ ...live('old', 'working'), workspaceId: 'other' }], 'w', 'CLI-2').length, 0)
})

test('gives each work session the round of its stage, whatever came after it opened', () => {
  const round = (stage: 'test' | 'review', passed: boolean, at: string) => ({ stage, passed, note: '', at })
  const tried = { ...task, stage: 'test' as const, rounds: [round('test', false, '3'), round('test', true, '6'), round('review', false, '8')] }
  const opened = (tileId: string, stage: 'implement' | 'test' | 'review', openedAt: string) => ({
    tileId, workspaceId: 'web', provider: 'claude' as const, workId: 'w', taskId: task.id, stage, openedAt,
  })
  const places = workSessionPlaces({
    ...snapshot,
    tasks: [tried],
    sessions: [
      { tileId: 'design', workspaceId: 'web', provider: 'claude', workId: 'w', stage: 'design', openedAt: '0' },
      opened('build', 'implement', '1'), opened('test', 'test', '2'), opened('build-2', 'implement', '4'),
      { ...opened('test-2', 'test', '5'), environmentId: 'client' }, opened('review', 'review', '7'), opened('test-3', 'test', '9'),
    ],
  })
  assert.deepEqual([...places].map(([tileId, { round: number }]) => [tileId, number]), [
    ['design', 1], ['build', 1], ['test', 1], ['build-2', 2], ['test-2', 2], ['review', 1], ['test-3', 3],
  ])
  assert.equal(places.get('test-2')?.environmentId, 'client')
  assert.equal(taskRound(tried, 'test'), 3)
  assert.equal(taskRound(tried, 'done'), 1)
})

test('describes what a task waits for before what its agent does', () => {
  assert.deepEqual(taskStatus(task, snapshot, []), { key: 'waitingTasks', tone: 'muted', tasks: 'CLI-1' })

  const free = { ...task, dependsOn: [] }
  assert.equal(taskStatus(free, snapshot, []).key, 'ready')
  assert.equal(taskStatus(free, snapshot, [live('new', 'working')]).key, 'agentWorking')
  assert.equal(taskStatus(free, snapshot, [live('new', 'needs-input')]).key, 'agentWaiting')
  assert.equal(taskStatus({ ...free, failedRounds: 2 }, snapshot, [live('new', 'working')]).key, 'stopped')
  // The implementing session does not count as the one checking.
  assert.equal(taskStatus({ ...free, stage: 'test' }, snapshot, [live('new', 'working')]).key, 'checkTest')

  const asked: WorkSnapshot = {
    ...snapshot,
    questions: [{
      id: 'P1', workId: 'w', stage: 'implement', text: '?', context: '', options: [], createdAt: '', taskIds: ['CLI-2'],
    }],
  }
  assert.deepEqual(taskStatus(free, asked, []), { key: 'waitingAnswers', tone: 'warning', count: 1 })
})

test('gives the reason a design cannot be approved or a work cannot start', () => {
  const design: Work['design'] = { status: 'pending', summary: '', contract: '', tasks: [], missingWorkspaces: [] }
  const base = { id: 'w', workspaceIds: ['web'] }
  assert.equal(approvalBlocker({ ...base, design }, []), 'blockedNotSubmitted')
  const missing = { ...design, status: 'submitted' as const, missingWorkspaces: [{ workspaceId: 'x', reason: '' }] }
  assert.equal(approvalBlocker({ ...base, design: missing }, []), 'blockedMissing')
  const leftOut = { ...missing, missingWorkspaces: [{ workspaceId: 'x', reason: '', resolution: 'left-out' as const }] }
  assert.equal(approvalBlocker({ ...base, design: leftOut }, []), null)
  const asked = { id: 'P1', workId: 'w', stage: 'design' as const, text: '?', context: '', options: [], createdAt: '', taskIds: [] }
  assert.equal(approvalBlocker({ ...base, design: leftOut }, [asked]), 'blockedQuestions')
  const outside = { number: 1, workspaceId: 'x', title: '', description: '', criteria: [], dependsOn: [] }
  assert.equal(approvalBlocker({ ...base, design: { ...leftOut, tasks: [outside] } }, []), 'blockedOutside')

  const input = { title: 'T', objective: 'O', criteria: ['c'], workspaceIds: ['web'] }
  assert.equal(startBlocker(input), null)
  assert.equal(startBlocker({ ...input, title: ' ' }), 'missingTitle')
  assert.equal(startBlocker({ ...input, criteria: [] }), 'missingCriteria')
  assert.equal(startBlocker({ ...input, workspaceIds: [] }), 'missingWorkspaces')
})

test('filters entries by the workspace of their task, or of the whole work', () => {
  const work = { id: 'w', workspaceIds: ['web', 'legacy'] } as Work
  const entry = { id: 'a', workId: 'w', stage: 'define' as const, what: '', reason: '', resumeWhen: '', author: 'user' as const, createdAt: '' }
  const entries = [entry, { ...entry, id: 'b', taskId: 'CLI-2', stage: 'implement' as const }]
  const data = { ...snapshot, works: [work] }
  const ids = (workspaceId: string, stage: '' | 'define' = '') => (
    filterEntries(data, entries, { workspaceId, workId: '', stage }).map((item) => item.id)
  )
  assert.deepEqual(ids('web'), ['a', 'b'])
  assert.deepEqual(ids('legacy'), ['a'])
  assert.deepEqual(ids('', 'define'), ['a'])
})

test('a changed decision needs a new task or work once its own is finished', () => {
  const work = (phase: string) => [{ id: 'w', phase }] as unknown as Work[]
  const done = { ...task, id: 'CLI-1', stage: 'done' as const }
  const data = { ...snapshot, works: work('tasks'), tasks: [done, task] }
  const kind = (value: WorkSnapshot, taskId?: string) => decisionFollowUp(value, { workId: 'w', taskId })

  assert.equal(kind(data, 'CLI-2'), null)
  assert.equal(kind({ ...data, works: work('design') }), null)
  assert.deepEqual(kind(data, 'CLI-1'), { kind: 'task', reason: 'taskFinished', suggested: true })
  assert.deepEqual(kind(data), { kind: 'task', reason: 'noTask', suggested: false })
  assert.equal(kind({ ...data, tasks: [done] })?.suggested, true)
  assert.equal(kind({ ...data, works: work('done') }, 'CLI-1')?.kind, 'work')
})

test('drops the IPC prefix from errors', () => {
  assert.equal(errorText(new Error("Error invoking remote method 'work:call': WorkError: No such work")), 'No such work')
})

test('only messages Yira cannot deliver on its own count as held', () => {
  const message = { id: 'm', workspaceId: 'legacy', tileId: 'tile', workId: 'w', text: 'Answer', createdAt: '2026-12-31T10:00:00.000Z' }
  const snapshot = { ...EMPTY_WORK_SNAPSHOT, works: [{ id: 'w', phase: 'tasks' }], messages: [message] } as unknown as WorkSnapshot
  const sessions = (status: string) => [{ workspaceId: 'legacy', tileId: 'tile', status }] as unknown as AgentActiveSession[]
  const sent = Date.parse(message.createdAt)
  const later = sent + MESSAGE_GRACE_MS

  assert.equal(undeliveredMessages(snapshot, sessions('done'), sent + 1_000).length, 0)
  assert.equal(undeliveredMessages(snapshot, sessions('working'), later).length, 0)
  assert.equal(undeliveredMessages(snapshot, sessions('needs-input'), later).length, 0)
  assert.equal(undeliveredMessages(snapshot, sessions('done'), later).length, 1)
  assert.equal(undeliveredMessages(snapshot, [], later).length, 1)
  assert.equal(undeliveredMessages({ ...snapshot, messages: [{ ...message, deliveredAt: 'x' }] }, [], later).length, 0)
  assert.equal(undeliveredMessages(snapshot, [], later, 'other').length, 0)
})

test('searches finished works by words and result, latest first', () => {
  const work = { key: 'CLI', objective: '', workspaceIds: ['web'], phase: 'done' }
  const works = [
    { ...work, id: 'w', title: 'Alta de clientes', updatedAt: '2026-12-01' },
    { ...work, id: 'x', key: 'PAY', title: 'Pagos', objective: 'Cobrar en línea', phase: 'discarded', discardReason: 'Sin presupuesto', updatedAt: '2026-12-02' },
  ] as unknown as Work[]
  const ids = (query: string, result: 'all' | 'done' | 'discarded' = 'all') => (
    filterFinishedWorks(snapshot, works, { query, result }).map((item) => item.id)
  )

  assert.deepEqual(ids(''), ['x', 'w'])
  assert.deepEqual(ids('', 'done'), ['w'])
  assert.deepEqual(ids('', 'discarded'), ['x'])
  assert.deepEqual(ids('  CLIENTES alta '), ['w'])
  assert.deepEqual(ids('alta pagos'), [])
  assert.deepEqual(ids('linea'), ['x'])
  assert.deepEqual(ids('Presupuésto'), ['x'])
  assert.deepEqual(ids('pay'), ['x'])
  // Tasks of the work count too, by id and by title.
  assert.deepEqual(ids('cli-2'), ['w'])
  assert.deepEqual(ids('form'), ['w'])
  assert.deepEqual(ids('form', 'discarded'), [])
})

test('pending is what was changed or left out and no work or dismissal has taken, latest first', () => {
  const decision = (id: string, createdAt: string, extra: Partial<WorkDecision> = {}): WorkDecision => ({
    id, workId: 'w', stage: 'define', what: id, why: 'Because', ifWrong: '', author: 'user', state: 'accepted', createdAt, ...extra,
  })
  const leftOut = (id: string, createdAt: string, extra: Partial<WorkNotDone> = {}): WorkNotDone => ({
    id, workId: 'w', stage: 'define', what: id, reason: 'Later', resumeWhen: '', author: 'user', createdAt, ...extra,
  })
  const data: WorkSnapshot = {
    ...snapshot,
    works: [{ id: 'w', title: 'Alta de clientes', workspaceIds: ['web', 'legacy'] } as Work],
    decisions: [
      decision('to-review', '9', { state: 'to-review', author: 'agent' }),
      decision('agreed', '8'),
      decision('before', '1', { state: 'replaced', replacedBy: 'changed', what: 'Diálogo nativo' }),
      decision('changed', '5', { pendingAt: '5' }),
      decision('changed-twice', '2', { pendingAt: '2', state: 'replaced' }),
    ],
    notDone: [
      leftOut('export', '6', { taskId: 'CLI-2' }),
      leftOut('taken', '4'),
      leftOut('finished', '3'),
      leftOut('dropped', '7', { dismissedAt: '7' }),
    ],
    includes: [{ entryId: 'taken', workId: 'x' }, { entryId: 'finished', workId: 'x', doneAt: '1' }],
  }
  const ids = (items: ReturnType<typeof pendingEntries>) => items.map(({ entry }) => entry.id)

  assert.deepEqual(pendingEntries(data).map(({ kind, entry }) => [kind, entry.id]), [['left-out', 'export'], ['changed', 'changed']])
  const all = changedAndLeftOut(data)
  assert.deepEqual(ids(showPending(data, all, 'changed')), ['changed'])
  assert.deepEqual(ids(showPending(data, all, 'in-work')), ['taken'])
  assert.deepEqual(ids(showPending(data, all, 'done')), ['finished'])
  assert.deepEqual(ids(showPending(data, all, 'dismissed')), ['dropped'])

  const free = pendingEntries(data)
  const filtered = (filter: Parameters<typeof filterPending>[2]) => ids(filterPending(data, free, filter))
  // The entry of a task belongs only to its workspace; the rest, to all of the work.
  assert.deepEqual(filtered({ workspaceIds: ['legacy'] }), ['changed'])
  assert.deepEqual(filtered({ workspaceIds: ['web', 'other'] }), ['export', 'changed'])
  assert.deepEqual(filtered({ workspaceIds: [] }), [])
  assert.deepEqual(filtered({ kind: 'left-out' }), ['export'])
  assert.deepEqual(filtered({ query: 'dialogo NATIVO' }), ['changed'])
  assert.deepEqual(filtered({ query: 'because clientes' }), ['changed'])
  assert.deepEqual(filtered({ query: 'later form' }), ['export'])
  assert.deepEqual(filtered({ query: 'nothing' }), [])
})

test('finds a decision by the text of the earlier entry it is linked to', () => {
  const earlier: WorkDecision = {
    id: 'e1', workId: 'e', stage: 'design', what: 'Show inactive customers', why: '', ifWrong: '', author: 'user',
    state: 'accepted', createdAt: '',
  }
  const linked: WorkDecision = {
    ...earlier, id: 'd1', workId: 'w', what: 'Hide them', link: { entryId: 'e1', relation: 'against' },
  }
  const data: WorkSnapshot = { ...EMPTY_WORK_SNAPSHOT, decisions: [earlier, linked] }
  assert.deepEqual(searchEntries(data, [linked], 'inactive'), [linked])
  assert.deepEqual(searchEntries({ ...data, decisions: [linked] }, [linked], 'inactive'), [])
})
