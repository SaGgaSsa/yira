import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'

import type { WorkArea, WorkCreateInput, WorkDesignInput, WorkDesignTask, WorkSession, WorkStage } from '@shared/work'
import { createWorkStore } from './workStore'
import { WorkError, type WorkStore } from './workStoreContract'
import { openWorkDatabase, WORK_MIGRATIONS } from './workStoreSchema'

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'yira-work-store-'))
  const databasePath = join(root, 'nested', 'work.db')
  let tick = 0
  const now = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++))
  const stores: WorkStore[] = []
  const open = () => {
    const store = createWorkStore({ databasePath, now })
    stores.push(store)
    return store
  }
  t.after(() => {
    for (const store of stores) {
      try {
        store.close()
      } catch {
        // Already closed by the test.
      }
    }
    rmSync(root, { recursive: true, force: true })
  })
  return { databasePath, open, store: open() }
}

function workInput(overrides: Partial<WorkCreateInput> = {}): WorkCreateInput {
  return {
    title: 'La nueva gestión de clientes',
    objective: 'Manage clients',
    criteria: ['Clients can be listed'],
    workspaceIds: ['api', 'web'],
    flow: 'full',
    ...overrides,
  }
}

function designTask(number: number, overrides: Partial<WorkDesignTask> = {}): WorkDesignTask {
  return {
    number,
    workspaceId: 'api',
    title: `Task ${number}`,
    description: '',
    criteria: [`Criterion ${number}`],
    dependsOn: [],
    ...overrides,
  }
}

function design(overrides: Partial<WorkDesignInput> = {}): WorkDesignInput {
  return {
    summary: 'Add an endpoint and a screen',
    contract: 'GET /clients',
    tasks: [designTask(1)],
    missingWorkspaces: [],
    ...overrides,
  }
}

function openSession(
  store: WorkStore,
  workId: string,
  stage: WorkStage,
  tileId: string,
  task?: { id: string; workspaceId: string },
): WorkSession {
  return store.registerSession({
    tileId,
    workspaceId: task?.workspaceId ?? 'general',
    provider: 'claude',
    workId,
    ...(task ? { taskId: task.id } : {}),
    stage,
  })
}

/** A full-flow work already in design, with its design session. */
function inDesign(store: WorkStore, overrides: Partial<WorkCreateInput> = {}) {
  const work = store.startWork(store.createWork(workInput(overrides)).id)
  return { work, session: openSession(store, work.id, 'design', 'design-tile') }
}

/** A full-flow work with approved tasks. */
function withTasks(store: WorkStore, tasks: WorkDesignTask[] = [designTask(1)]) {
  const { work, session } = inDesign(store)
  store.submitDesign(session, design({ tasks }))
  store.approveDesign(work.id)
  return { work: store.snapshot().works.find((item) => item.id === work.id)!, tasks: store.snapshot().tasks }
}

const evidenceFor = (criteria: string[]) => criteria.map((criterion) => ({ criterion, evidence: 'ran the test' }))

function rejects(action: () => unknown, pattern: RegExp): void {
  assert.throws(action, (error) => error instanceof WorkError && pattern.test(error.message))
}

test('runs a full-flow work from definition to close', (t) => {
  const { store } = setup(t)
  const created = store.createWork(workInput())
  assert.equal(created.key, 'NUE')
  assert.equal(created.phase, 'define')
  assert.equal(created.design.status, 'pending')

  const work = store.startWork(created.id)
  assert.equal(work.phase, 'design')
  const designer = openSession(store, work.id, 'design', 'design-tile')
  store.addDecision(designer, { what: 'Use REST', why: 'It is there', ifWrong: 'Rewrite the client' })
  store.submitDesign(designer, design({
    tasks: [designTask(2, { workspaceId: 'web', dependsOn: [1] }), designTask(1)],
  }))
  assert.equal(store.approveDesign(work.id).phase, 'tasks')

  const [first, second] = store.snapshot().tasks
  assert.equal(first!.id, 'NUE-1')
  assert.deepEqual(second!.dependsOn, ['NUE-1'])
  assert.equal(store.snapshot().decisions[0]!.state, 'accepted')
  rejects(() => openSession(store, work.id, 'implement', 'web-tile', second), /waits for NUE-1/)

  for (const task of [first!, second!]) {
    const session = openSession(store, work.id, 'implement', `impl-${task.id}`, task)
    const submitted = store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })
    assert.equal(submitted.stage, 'test')
    assert.equal(store.recordTaskResult(task.id, { passed: true, note: '' }).stage, 'review')
    assert.equal(store.recordTaskResult(task.id, { passed: true, note: 'fine' }).stage, 'done')
  }

  assert.equal(store.closeWork(work.id).phase, 'done')
  assert.equal(store.getSession('general', 'design-tile'), null)
  assert.equal(store.events(work.id, 1)[0]!.type, 'work-closed')
  assert.equal(store.events(work.id).at(-1)!.type, 'work-created')
  rejects(() => store.discardWork(work.id, 'late'), /can no longer change/)
})

test('runs a short-flow work with one task per workspace', (t) => {
  const { store } = setup(t)
  const work = store.startWork(store.createWork(workInput({ title: 'Fix the CLI', flow: 'short' })).id)
  assert.equal(work.phase, 'tasks')
  const tasks = store.snapshot().tasks
  assert.deepEqual(tasks.map((task) => [task.id, task.workspaceId]), [['FIX-1', 'api'], ['FIX-2', 'web']])
  assert.deepEqual(tasks[0]!.criteria, work.criteria)

  const extra = store.createTask({
    workId: work.id, workspaceId: 'api', title: 'Docs', description: '', criteria: ['Written'], dependsOn: ['FIX-1'],
  })
  assert.equal(extra.id, 'FIX-3')
  store.discardTask(extra.id, 'Not needed', 'When asked')
  assert.equal(store.snapshot().notDone[0]!.author, 'user')
  assert.ok(store.snapshot().notDone[0]!.dismissedAt)

  for (const task of tasks) {
    const session = openSession(store, work.id, 'implement', `impl-${task.id}`, task)
    store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })
    rejects(() => store.closeWork(work.id), /Finish or discard/)
    assert.equal(store.recordTaskResult(task.id, { passed: true, note: '' }).stage, 'done')
  }
  assert.equal(store.closeWork(work.id).phase, 'done')
})

test('keeps keys unique across works, including discarded ones', (t) => {
  const { store } = setup(t)
  const first = store.createWork(workInput({ title: 'CLI' }))
  store.discardWork(first.id, 'duplicate')
  assert.equal(store.createWork(workInput({ title: 'Client sync' })).key, 'CLI2')
  assert.equal(store.createWork(workInput({ title: 'Cli again' })).key, 'CLI3')
  assert.equal(store.createWork(workInput({ title: 'el 42' })).key, 'WRK')
})

test('rejects invalid input without changing or notifying anything', (t) => {
  const { store } = setup(t)
  const work = store.createWork(workInput({ criteria: [] }))
  let notifications = 0
  const unsubscribe = store.subscribe(() => {
    notifications += 1
  })
  const before = store.snapshot()
  const events = store.events(work.id)

  rejects(() => store.createWork(workInput({ title: '  ' })), /title is required/)
  rejects(() => store.createWork(workInput({ title: 'x'.repeat(141) })), /too long/)
  rejects(() => store.createWork(workInput({ objective: 'a\u0007b' })), /control characters/)
  rejects(() => store.createWork(workInput({ workspaceIds: [] })), /at least one workspace/)
  rejects(() => store.createWork(workInput({ workspaceIds: ['api', 'api'] })), /twice/)
  rejects(() => store.createWork(workInput({ criteria: Array(21).fill('c') })), /too many/)
  rejects(() => store.startWork(work.id), /criterion/)
  // Fails after the title was already accepted, inside the transaction.
  rejects(() => store.updateWork(work.id, { title: 'Other', workspaceIds: [] }), /at least one workspace/)

  assert.deepEqual(store.snapshot(), before)
  assert.deepEqual(store.events(work.id), events)
  assert.equal(notifications, 0)

  store.updateWork(work.id, { criteria: ['one'] })
  assert.equal(notifications, 1)
  store.removeSession('api', 'unknown')
  assert.equal(notifications, 1)
  unsubscribe()
  store.startWork(work.id)
  assert.equal(notifications, 1)
})

test('a listener that throws does not break the change', (t) => {
  const { store } = setup(t)
  t.mock.method(console, 'error', () => {})
  let reached = false
  store.subscribe(() => {
    throw new Error('boom')
  })
  store.subscribe(() => {
    reached = true
  })
  store.createWork(workInput())
  assert.equal(reached, true)
  assert.equal(store.snapshot().works.length, 1)
})

test('validates the design: cycles, numbering, workspaces and dependencies', (t) => {
  const { store } = setup(t)
  const { session } = inDesign(store)
  rejects(() => store.submitDesign(session, design({
    tasks: [designTask(1, { dependsOn: [2] }), designTask(2, { dependsOn: [1] })],
  })), /cycle/)
  rejects(() => store.submitDesign(session, design({ tasks: [designTask(1, { dependsOn: [1] })] })), /cycle/)
  rejects(() => store.submitDesign(session, design({ tasks: [designTask(2)] })), /without gaps/)
  rejects(() => store.submitDesign(session, design({ tasks: [designTask(1, { dependsOn: [5] })] })), /does not exist/)
  rejects(() => store.submitDesign(session, design({ tasks: [designTask(1, { workspaceId: 'ops' })] })), /not part/)
  rejects(() => store.submitDesign(session, design({ tasks: [designTask(1, { criteria: [] })] })), /criterion/)
  rejects(() => store.submitDesign(session, design({ tasks: [] })), /at least one task/)
  rejects(() => store.submitDesign(session, design({
    missingWorkspaces: [{ workspaceId: 'api', reason: 'no' }],
  })), /already part/)
  assert.equal(store.snapshot().works[0]!.design.status, 'pending')
})

test('handles missing workspaces and requested changes', (t) => {
  const { store } = setup(t)
  const { work, session } = inDesign(store)
  const submission = design({
    tasks: [designTask(1), designTask(2, { workspaceId: 'ops' })],
    missingWorkspaces: [{ workspaceId: 'ops', reason: 'Deploys live there' }, { workspaceId: 'docs', reason: 'Docs' }],
  })
  store.submitDesign(session, submission)
  rejects(() => store.approveDesign(work.id), /Resolve the missing/)
  store.resolveMissingWorkspace(work.id, 'ops', 'left-out')
  assert.deepEqual(store.resolveMissingWorkspace(work.id, 'docs', 'added').workspaceIds, ['api', 'web', 'docs'])
  rejects(() => store.approveDesign(work.id), /left out/)

  const changed = store.requestDesignChanges(work.id, 'Do it without ops')
  assert.equal(changed.design.status, 'changes-requested')
  const [message] = store.pendingMessages()
  assert.equal(message!.tileId, 'design-tile')
  assert.match(message!.text, /Do it without ops/)

  const again = store.submitDesign(session, submission)
  assert.deepEqual(again.design.missingWorkspaces.map((missing) => missing.resolution), ['left-out', 'added'])
  assert.equal(again.design.feedback, undefined)
  store.submitDesign(session, design())
  assert.equal(store.approveDesign(work.id).phase, 'tasks')

  const decisions = store.snapshot().decisions
  assert.equal(decisions.length, 2)
  assert.ok(decisions.every((decision) => decision.author === 'user' && decision.state === 'accepted'))
  rejects(() => store.updateWork(work.id, { title: 'late' }), /only change while defining/)
  rejects(() => store.updateWork(work.id, { workspaceIds: ['web'] }), /it has tasks/)
  assert.deepEqual(store.updateWork(work.id, { workspaceIds: ['api'] }).workspaceIds, ['api'])
})

test('one answer serves every session waiting on a shared question', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store, [designTask(1), designTask(2, { workspaceId: 'web' })])
  const [first, second] = tasks
  const one = openSession(store, work.id, 'implement', 'one', first)
  const two = openSession(store, work.id, 'implement', 'two', second)

  rejects(() => store.addQuestion(one, { text: 'Which?', context: '', options: ['A'], recommended: 'B' }), /one of the options/)
  rejects(() => store.addQuestion(one, { text: 'Which?', context: '', options: Array(7).fill('A') }), /too many/)
  const question = store.addQuestion(one, { text: 'Which id?', context: '', options: ['int', 'uuid'], recommended: 'uuid' })
  assert.equal(question.id, 'P1')
  assert.deepEqual(store.joinQuestion(two, question.id).taskIds, [first!.id, second!.id])
  rejects(() => store.submitTask(two, { evidence: evidenceFor(second!.criteria), decisions: 'none' }), /P1/)

  assert.equal(store.answerQuestion('P1', 'uuid').answer, 'uuid')
  rejects(() => store.answerQuestion('P1', 'int'), /already answered/)
  rejects(() => store.joinQuestion(two, 'P1'), /already answered/)

  const messages = store.pendingMessages()
  assert.deepEqual(messages.map((message) => message.tileId), ['one', 'two'])
  assert.equal(
    messages[0]!.text,
    'Yira: the user answered P1.\n\nQuestion: Which id?\nAnswer: uuid\n\nContinue with the work that was waiting for it.',
  )
  const answered = store.snapshot().decisions.filter((decision) => decision.what.includes('Which id?'))
  assert.equal(answered.length, 1)
  assert.equal(answered[0]!.why, '')

  store.markMessageDelivered(messages[0]!.id)
  assert.deepEqual(store.pendingMessages().map((message) => message.tileId), ['two'])
})

test('an answer names the questions its task still waits for', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store, [designTask(1), designTask(2, { workspaceId: 'web' })])
  const one = openSession(store, work.id, 'implement', 'one', tasks[0])
  const two = openSession(store, work.id, 'implement', 'two', tasks[1])
  store.addQuestion(one, { text: 'Which id?', context: '', options: [] })
  store.addQuestion(one, { text: 'Which size?', context: '', options: [] })
  store.addQuestion(two, { text: 'Which color?', context: '', options: [] })

  store.answerQuestion('P1', 'uuid')
  store.answerQuestion('P2', '50')
  const [first, second] = store.pendingMessages().map((message) => message.text)
  assert.ok(first!.endsWith('Still without an answer: P2. Do not build what depends on them.'))
  assert.ok(second!.endsWith('Continue with the work that was waiting for it.'))
})

test('keeps how to try a task and what only the user can judge until it goes back', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store, [designTask(1, { criteria: ['Feels fast'] })])
  const session = openSession(store, work.id, 'implement', 'impl', tasks[0]!)
  const evidence = [{ criterion: 'Feels fast', evidence: 'Jump twice', needsUser: true as const }]

  const submitted = store.submitTask(session, { evidence, howToTry: ' Run it and jump ', decisions: 'none' })
  assert.equal(submitted.howToTry, 'Run it and jump')
  assert.deepEqual(submitted.evidence, evidence)

  const back = store.recordTaskResult(tasks[0]!.id, { passed: false, note: 'Too slow' })
  assert.equal(back.howToTry, undefined)
  assert.equal(store.submitTask(session, { evidence, decisions: 'none' }).howToTry, undefined)
})

test('rejects a submission for each reason', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store, [designTask(1, { criteria: ['Lists clients', 'Has tests'] })])
  const task = tasks[0]!
  const session = openSession(store, work.id, 'implement', 'impl', task)
  const full = evidenceFor(task.criteria)

  rejects(() => store.submitTask(session, { evidence: full.slice(0, 1), decisions: 'none' }), /Has tests/)
  rejects(() => store.submitTask(session, { evidence: full, decisions: 'recorded' }), /No decision is recorded/)
  rejects(() => store.submitTask({ ...session, stage: 'test' }, { evidence: full, decisions: 'none' }), /implementing/)
  rejects(() => store.addDecision(session, { what: 'x', why: 'y' }), /ifWrong/)
  store.addQuestion(session, { text: 'Sure?', context: '', options: [] })
  rejects(() => store.submitTask(session, { evidence: full, decisions: 'none' }), /P1/)
  store.answerQuestion('P1', 'yes')
  store.addDecision(session, { what: 'Cache it', why: 'Speed', ifWrong: 'Stale data' })

  const submitted = store.submitTask(session, {
    evidence: [{ criterion: '  lists CLIENTS ', evidence: 'ok' }, full[1]!],
    decisions: 'recorded',
  })
  assert.equal(submitted.stage, 'test')
  rejects(() => store.submitTask(session, { evidence: full, decisions: 'none' }), /not in implement/)
})

test('stops a task after two failed rounds until the user resumes it', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store)
  const task = tasks[0]!
  const session = openSession(store, work.id, 'implement', 'impl', task)
  const submit = () => store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })

  submit()
  rejects(() => store.recordTaskResult(task.id, { passed: false, note: '' }), /note is required/)
  const first = store.recordTaskResult(task.id, { passed: false, note: 'Empty list crashes' })
  assert.deepEqual([first.stage, first.failedRounds, first.evidence.length], ['implement', 1, 0])
  const [message] = store.pendingMessages()
  assert.equal(
    message!.text,
    `Yira: ${task.id} did not pass the test.\n\nEmpty list crashes\n\nFix it and submit the task again with task_submit.`,
  )
  store.markMessageDelivered(message!.id)

  submit()
  const second = store.recordTaskResult(task.id, { passed: false, note: 'Still crashes' })
  assert.equal(second.failedRounds, 2)
  assert.equal(second.rounds.length, 2)
  assert.deepEqual(store.pendingMessages(), [])
  rejects(submit, /stopped/)
  rejects(() => openSession(store, work.id, 'implement', 'other', task), /stopped/)

  assert.equal(store.resumeTask(task.id).failedRounds, 0)
  assert.match(store.pendingMessages()[0]!.text, /Still crashes/)
  rejects(() => store.resumeTask(task.id), /not stopped/)
})

test('replaces decisions and closes the questions of a discarded task', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store)
  const task = tasks[0]!
  const session = openSession(store, work.id, 'implement', 'impl', task)
  const decision = store.addDecision(session, { what: 'Use int ids', why: 'Simple', ifWrong: 'Migration' })

  const replacement = store.replaceDecision(decision.id, { what: 'Use uuid', why: 'Merging' })
  assert.deepEqual([replacement.taskId, replacement.stage, replacement.author], [task.id, 'implement', 'user'])
  const old = store.snapshot().decisions.find((item) => item.id === decision.id)!
  assert.deepEqual([old.state, old.replacedBy], ['replaced', replacement.id])
  assert.match(store.pendingMessages()[0]!.text, /Use uuid/)
  rejects(() => store.replaceDecision(decision.id, { what: 'x', why: 'y' }), /already replaced/)
  rejects(() => store.acceptDecision(replacement.id), /already accepted/)

  store.addQuestion(session, { text: 'Paginate?', context: '', options: [] })
  const decisions = store.snapshot().decisions.length
  store.discardTask(task.id, 'Out of scope', 'Next release')
  assert.equal(store.snapshot().questions[0]!.answer, 'Discarded')
  assert.equal(store.snapshot().decisions.length, decisions)
  // The replacement was still undelivered, so discarding the task drops it.
  assert.deepEqual(store.pendingMessages(), [])
  rejects(() => store.addQuestion(session, { text: 'More?', context: '', options: [] }), /discarded/)
})

test('keeps everything when the file is reopened', (t) => {
  const { store, open } = setup(t)
  const { work, tasks } = withTasks(store)
  const session = openSession(store, work.id, 'implement', 'impl', tasks[0])
  store.addQuestion(session, { text: 'Which?', context: 'ctx', options: ['A', 'B'], recommended: 'A' })
  store.addNotDone(session, { what: 'Export', reason: 'Later', resumeWhen: 'v2' })
  store.answerQuestion('P1', 'A')
  const snapshot = store.snapshot()
  const events = store.events(work.id)
  store.close()

  const reopened = open()
  assert.deepEqual(reopened.snapshot(), snapshot)
  assert.deepEqual(reopened.events(work.id), events)
  assert.deepEqual(reopened.getSession('api', 'impl'), session)
})

test('dismisses and restores something left undone, even in a finished work', (t) => {
  const { store, open } = setup(t)
  const work = store.startWork(store.createWork(workInput({ flow: 'short', workspaceIds: ['api'] })).id)
  const task = store.snapshot().tasks[0]!
  const session = openSession(store, work.id, 'implement', 'impl', task)
  const { id } = store.addNotDone(session, { what: 'Export', reason: 'Later', resumeWhen: 'v2' })
  store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })
  store.recordTaskResult(task.id, { passed: true, note: '' })
  store.closeWork(work.id)
  let notifications = 0
  store.subscribe(() => { notifications += 1 })

  const entry = () => store.snapshot().notDone[0]!
  store.dismissPending(id)
  const dismissed = entry()
  assert.ok(dismissed.dismissedAt)
  store.dismissPending(id)
  assert.deepEqual(entry(), dismissed)
  const [event] = store.events(work.id, 1)
  assert.deepEqual(
    [event!.type, event!.author, event!.detail, event!.taskId],
    ['not-done-dismissed', 'user', 'Export', task.id],
  )
  assert.equal(notifications, 1)
  store.close()

  const reopened = open()
  assert.deepEqual(reopened.snapshot().notDone, [dismissed])
  const events = reopened.events(work.id).length
  reopened.restorePending(id)
  reopened.restorePending(id)
  assert.equal(reopened.snapshot().notDone[0]!.dismissedAt, undefined)
  assert.equal(reopened.events(work.id).length, events + 1)
  assert.equal(reopened.events(work.id, 1)[0]!.type, 'not-done-restored')
  rejects(() => reopened.dismissPending('nope'), /Unknown pending item: nope/)
  rejects(() => reopened.restorePending('nope'), /Unknown pending item: nope/)
})

test('keeps what a version 1 database left undone, not dismissed', (t) => {
  const { databasePath } = setup(t)
  const oldPath = `${databasePath}.old`
  const old = openWorkDatabase(oldPath, WORK_MIGRATIONS.slice(0, 1))
  old.exec(`
    INSERT INTO works (id, work_key, title, objective, criteria, flow, phase, design, created_at, updated_at)
    VALUES ('w', 'OLD', 'Old', 'Old', '[]', 'short', 'done', '{}', 'at', 'at');
    INSERT INTO not_done (id, work_id, stage, what, reason, resume_when, author, created_at)
    VALUES ('n', 'w', 'implement', 'Export', 'Later', 'v2', 'agent', 'at');
  `)
  old.close()

  const store = createWorkStore({ databasePath: oldPath })
  assert.deepEqual(store.snapshot().notDone, [{
    id: 'n', workId: 'w', stage: 'implement', what: 'Export', reason: 'Later', resumeWhen: 'v2', author: 'agent',
    createdAt: 'at',
  }])
  store.dismissPending('n')
  assert.ok(store.snapshot().notDone[0]!.dismissedAt)
  // Before the temporary folder is removed.
  store.close()
})

test('rejects a database from a newer version without touching it', (t) => {
  const { store, open, databasePath } = setup(t)
  store.close()
  const raw = new DatabaseSync(databasePath)
  raw.exec('PRAGMA journal_mode = DELETE')
  raw.exec('PRAGMA user_version = 99')
  raw.close()

  rejects(open, /newer version/)
  const check = new DatabaseSync(databasePath)
  assert.equal(check.prepare('PRAGMA journal_mode').get()!.journal_mode, 'delete')
  assert.equal(check.prepare('PRAGMA user_version').get()!.user_version, 99)
  check.close()
})

test('copies the database before migrating it and keeps an earlier copy', (t) => {
  const { store, databasePath } = setup(t)
  store.createWork(workInput())
  store.close()
  const backupPath = `${databasePath}.v${WORK_MIGRATIONS.length}.bak`
  assert.equal(existsSync(backupPath), false)

  openWorkDatabase(databasePath, [...WORK_MIGRATIONS, 'CREATE TABLE extra (id TEXT)']).close()
  const backup = new DatabaseSync(backupPath)
  assert.equal(backup.prepare('SELECT COUNT(*) AS count FROM works').get()!.count, 1)
  assert.equal(backup.prepare('PRAGMA user_version').get()!.user_version, WORK_MIGRATIONS.length)
  backup.close()

  const raw = new DatabaseSync(databasePath)
  raw.exec(`PRAGMA user_version = ${WORK_MIGRATIONS.length}; DROP TABLE extra; DELETE FROM events`)
  raw.exec('DELETE FROM work_workspaces; DELETE FROM works')
  raw.close()
  openWorkDatabase(databasePath, [...WORK_MIGRATIONS, 'CREATE TABLE extra (id TEXT)']).close()
  const kept = new DatabaseSync(backupPath)
  assert.equal(kept.prepare('SELECT COUNT(*) AS count FROM works').get()!.count, 1)
  kept.close()
})

test('sends an answer to the session that now holds the task or the design', (t) => {
  const { store } = setup(t)
  const { work, session } = inDesign(store)
  store.addQuestion(session, { text: 'Which style?', context: '', options: [] })
  openSession(store, work.id, 'design', 'design-again')
  store.answerQuestion('P1', 'REST')
  assert.deepEqual(store.pendingMessages().map((message) => message.tileId), ['design-again'])

  store.submitDesign(session, design())
  store.approveDesign(work.id)
  const task = store.snapshot().tasks[0]!
  const first = openSession(store, work.id, 'implement', 'first', task)
  const second = openSession(store, work.id, 'implement', 'second', task)
  store.addQuestion(first, { text: 'Which id?', context: '', options: [] })
  store.joinQuestion(second, 'P2')
  openSession(store, work.id, 'implement', 'third', task)
  store.answerQuestion('P2', 'uuid')
  const answers = store.pendingMessages().filter((message) => message.questionId === 'P2')
  assert.deepEqual(answers.map((message) => message.tileId), ['third'])
})

test('moves what is still owed to a new session of the same task and stage', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store, [designTask(1), designTask(2)])
  const [first, second] = tasks
  const one = openSession(store, work.id, 'implement', 'one', first)
  const other = openSession(store, work.id, 'implement', 'other', second)
  store.addQuestion(one, { text: 'Which id?', context: '', options: [] })
  store.addQuestion(other, { text: 'Which port?', context: '', options: [] })
  store.answerQuestion('P1', 'uuid')
  store.answerQuestion('P2', '80')

  openSession(store, work.id, 'implement', 'one-again', first)
  assert.deepEqual(
    store.pendingMessages().map((message) => [message.questionId, message.tileId]),
    [['P1', 'one-again'], ['P2', 'other']],
  )
  assert.equal(store.pendingMessages()[0]!.deliveredAt, undefined)
})

test('delivers one answer once when both earlier sessions were removed', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store)
  const task = tasks[0]!
  const first = openSession(store, work.id, 'implement', 'first', task)
  const second = openSession(store, work.id, 'implement', 'second', task)
  store.addQuestion(first, { text: 'Which id?', context: '', options: [] })
  store.joinQuestion(second, 'P1')
  store.removeSession('api', 'first')
  store.removeSession('api', 'second')
  store.answerQuestion('P1', 'uuid')
  assert.equal(store.pendingMessages().length, 2)

  openSession(store, work.id, 'implement', 'third', task)
  assert.deepEqual(store.pendingMessages().map((message) => message.tileId), ['third'])
})

test('discards the pending messages of a discarded task', (t) => {
  const { store } = setup(t)
  const { work, tasks } = withTasks(store, [designTask(1), designTask(2)])
  const [first, second] = tasks
  const one = openSession(store, work.id, 'implement', 'one', first)
  const two = openSession(store, work.id, 'implement', 'two', second)
  store.addDecision(one, { what: 'Use int ids', why: 'Simple', ifWrong: 'Migration' })
  store.replaceDecision(store.snapshot().decisions[0]!.id, { what: 'Use uuid', why: 'Merging' })
  store.addQuestion(one, { text: 'Shared?', context: '', options: [] })
  store.joinQuestion(two, 'P1')
  const [message] = store.pendingMessages()

  store.discardTask(first!.id, 'Out of scope', 'Later')
  assert.deepEqual(store.pendingMessages(), [])
  assert.deepEqual(store.snapshot().messages, [])
  store.markMessageDelivered(message!.id)
  assert.deepEqual(store.snapshot().messages, [])

  // Answered afterwards, a shared question no longer reaches the discarded task.
  store.answerQuestion('P1', 'yes')
  assert.deepEqual(store.pendingMessages().map((item) => item.tileId), ['two'])
})

test('discards the pending messages of a finished or discarded work', (t) => {
  const { store } = setup(t)
  const discarded = inDesign(store)
  store.addQuestion(discarded.session, { text: 'Which?', context: '', options: [] })
  store.answerQuestion('P1', 'A')
  store.discardWork(discarded.work.id, 'Cancelled')

  const closed = store.startWork(store.createWork(workInput({ flow: 'short', workspaceIds: ['api'] })).id)
  const task = store.snapshot().tasks[0]!
  const session = openSession(store, closed.id, 'implement', 'impl', task)
  store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })
  store.recordTaskResult(task.id, { passed: false, note: 'Broken' })
  store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })
  store.recordTaskResult(task.id, { passed: true, note: '' })
  assert.equal(store.pendingMessages().length, 1)
  store.closeWork(closed.id)

  assert.deepEqual(store.pendingMessages(), [])
  assert.deepEqual(store.snapshot().messages, [])
})

test('keeps at least one criterion once the work left definition', (t) => {
  const { store } = setup(t)
  const work = store.createWork(workInput())
  assert.deepEqual(store.updateWork(work.id, { criteria: [] }).criteria, [])
  store.updateWork(work.id, { criteria: ['one'] })
  store.startWork(work.id)
  rejects(() => store.updateWork(work.id, { criteria: [] }), /at least one acceptance criterion/)
  assert.deepEqual(store.snapshot().works[0]!.criteria, ['one'])
})

test('does not approve a design with open design questions', (t) => {
  const { store } = setup(t)
  const { work, session } = inDesign(store)
  store.submitDesign(session, design())
  store.addQuestion(session, { text: 'Which style?', context: '', options: [] })
  rejects(() => store.approveDesign(work.id), /Answer P1 before approving/)
  assert.deepEqual(store.snapshot().tasks, [])
  store.answerQuestion('P1', 'REST')
  assert.equal(store.approveDesign(work.id).phase, 'tasks')
})

/** A finished one-task work that left a changed decision and something undone. */
function leftovers(store: WorkStore, title = 'Old export') {
  const { work, task, session } = shortWork(store, title)
  const taken = store.addDecision(session, { what: 'Use int ids', why: 'Simple', ifWrong: 'Migration' })
  const skipped = store.addNotDone(session, { what: 'Export', reason: 'Later', resumeWhen: 'v2' })
  store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'recorded' })
  store.recordTaskResult(task.id, { passed: true, note: '' })
  store.closeWork(work.id)
  const changed = store.replaceDecision(taken.id, { what: 'Use uuid', why: 'Merging' })
  return { work, taken, changed, skipped }
}

/** A started one-task work with the session of its task. */
function shortWork(store: WorkStore, title: string, pending?: string[]) {
  const created = store.createWork(workInput({
    title, flow: 'short', workspaceIds: ['api'], ...(pending ? { pending } : {}),
  }))
  const work = store.startWork(created.id)
  const task = store.snapshot().tasks.find((candidate) => candidate.workId === work.id)!
  return { work, task, session: openSession(store, work.id, 'implement', `impl-${task.id}`, task) }
}

const decisionOf = (store: WorkStore, id: string) => store.snapshot().decisions.find((item) => item.id === id)!

const included = (store: WorkStore) => store.snapshot().includes.map((include) => [include.entryId, include.workId])

test('marks a change of the user as pending only when no session is going to apply it', (t) => {
  const { store } = setup(t)
  const { changed } = leftovers(store)
  assert.equal(changed.pendingAt, changed.createdAt)

  const { task, session } = shortWork(store, 'Running')
  const decision = store.addDecision(session, { what: 'Cache it', why: 'Speed', ifWrong: 'Stale' })
  const replaced = store.replaceDecision(decision.id, { what: 'No cache', why: 'Stale' })
  assert.equal(replaced.pendingAt, undefined)

  store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'recorded' })
  store.recordTaskResult(task.id, { passed: true, note: '' })
  // Every task is finished now, so nobody is left to apply this one.
  assert.ok(store.replaceDecision(replaced.id, { what: 'Cache', why: 'Slow' }).pendingAt)
})

test('a new work takes up pending entries of another one, in the order given', (t) => {
  const { store } = setup(t)
  const { changed, skipped } = leftovers(store)
  const work = store.createWork(workInput({ title: 'Follow up', pending: [skipped.id, changed.id] }))

  assert.deepEqual(included(store), [[skipped.id, work.id], [changed.id, work.id]])
  assert.deepEqual(
    store.events(work.id, 2).map((event) => [event.type, event.author, event.detail]),
    [['pending-included', 'user', 'Use uuid'], ['pending-included', 'user', 'Export']],
  )
})

test('does not create the work when one of its pending entries is not valid', (t) => {
  const { store } = setup(t)
  const { work, taken, changed, skipped } = leftovers(store)
  const running = shortWork(store, 'Running')
  const toReview = store.addDecision(running.session, { what: 'Cache it', why: 'Speed', ifWrong: 'Stale' })
  const agreed = store.recordUserDecision(running.work.id, { what: 'Keep REST', why: 'Known' })
  const dismissed = store.addNotDone(running.session, { what: 'Import', reason: 'Later', resumeWhen: 'v2' })
  store.dismissPending(dismissed.id)
  store.createWork(workInput({ title: 'Holder', pending: [skipped.id] }))
  const before = store.snapshot()
  const events = store.events(work.id)
  const create = (...pending: string[]) => () => store.createWork(workInput({ pending: [changed.id, ...pending] }))

  rejects(create(toReview.id), /Agree with it or change it first\./)
  rejects(create(agreed.id), /is not pending/)
  rejects(create(taken.id), /already replaced/)
  rejects(create(dismissed.id), /was dismissed/)
  rejects(create(skipped.id), /already in the work “Holder”/)
  rejects(create('nope'), /Unknown pending item: nope/)
  rejects(create(changed.id), /listed twice/)
  rejects(create(...Array.from({ length: 50 }, (_, index) => `id-${index}`)), /too many/)

  assert.deepEqual(store.snapshot(), before)
  assert.deepEqual(store.events(work.id), events)
})

test('replaces the pending list while defining and only adds to it afterwards', (t) => {
  const { store } = setup(t)
  const { changed, skipped } = leftovers(store)
  const work = store.createWork(workInput({ title: 'Follow up', flow: 'short', pending: [changed.id] }))

  store.updateWork(work.id, { pending: [skipped.id] })
  assert.deepEqual(included(store), [[skipped.id, work.id]])
  assert.ok(store.events(work.id).some((event) => event.type === 'pending-released' && event.detail === 'Use uuid'))
  store.updateWork(work.id, { pending: [skipped.id, changed.id] })
  assert.deepEqual(included(store), [[skipped.id, work.id], [changed.id, work.id]])
  store.updateWork(work.id, { pending: [] })
  assert.deepEqual(included(store), [])

  store.startWork(work.id)
  rejects(() => store.updateWork(work.id, { pending: [skipped.id] }), /includePending/)
  store.includePending(work.id, [changed.id])
  store.includePending(work.id, [skipped.id])
  assert.deepEqual(included(store), [[changed.id, work.id], [skipped.id, work.id]])

  let notifications = 0
  store.subscribe(() => { notifications += 1 })
  store.includePending(work.id, [skipped.id])
  assert.equal(notifications, 0)

  store.discardWork(work.id, 'Cancelled')
  assert.deepEqual(included(store), [])
  rejects(() => store.includePending(work.id, [skipped.id]), /can no longer change/)
})

test('limits how many pending entries one work takes up', (t) => {
  const { store } = setup(t)
  const { session } = shortWork(store, 'Source')
  const ids = Array.from({ length: 51 }, (_, index) => (
    store.addNotDone(session, { what: `Item ${index}`, reason: 'r', resumeWhen: 'w' }).id
  ))
  const work = store.createWork(workInput({ title: 'Target', pending: ids.slice(0, 50) }))

  rejects(() => store.includePending(work.id, [ids[50]!]), /at most 50/)
  assert.equal(store.snapshot().includes.length, 50)
})

test('releases, dismisses and restores pending entries', (t) => {
  const { store } = setup(t)
  const { work: source, changed, skipped } = leftovers(store)
  const work = store.createWork(workInput({ title: 'Follow up', pending: [changed.id, skipped.id] }))

  rejects(() => store.dismissPending(changed.id), /is in the work “Follow up”/)
  rejects(() => store.dismissPending(skipped.id), /is in the work “Follow up”/)

  store.releasePending(changed.id)
  assert.equal(store.events(work.id, 1)[0]!.type, 'pending-released')
  const events = store.events(work.id).length
  store.releasePending(changed.id)
  store.releasePending('nope')
  assert.equal(store.events(work.id).length, events)

  store.dismissPending(changed.id)
  store.dismissPending(changed.id)
  assert.ok(decisionOf(store, changed.id).dismissedAt)
  assert.equal(store.events(source.id, 1)[0]!.type, 'decision-dismissed')
  rejects(() => store.includePending(work.id, [changed.id]), /was dismissed/)
  store.restorePending(changed.id)
  assert.equal(decisionOf(store, changed.id).dismissedAt, undefined)
  assert.equal(store.events(source.id, 1)[0]!.type, 'decision-restored')

  const agreed = store.recordUserDecision(work.id, { what: 'Keep REST', why: 'Known' })
  rejects(() => store.dismissPending(agreed.id), /is not pending/)
  rejects(() => store.restorePending(agreed.id), /is not pending/)
})

test('what the user leaves out is born resolved and can be restored', (t) => {
  const { store } = setup(t)
  const { task } = shortWork(store, 'Running')
  store.discardTask(task.id, 'Not needed', 'When asked')
  const [entry] = store.snapshot().notDone

  assert.equal(entry!.dismissedAt, entry!.createdAt)
  rejects(() => store.createWork(workInput({ pending: [entry!.id] })), /was dismissed/)
  store.restorePending(entry!.id)
  store.createWork(workInput({ pending: [entry!.id] }))
  assert.equal(store.snapshot().includes.length, 1)
})

test('closing a work keeps what it did and frees the rest', (t) => {
  const { store } = setup(t)
  const { changed, skipped } = leftovers(store)
  const { work, task, session } = shortWork(store, 'Follow up', [changed.id, skipped.id])
  store.submitTask(session, { evidence: evidenceFor(task.criteria), decisions: 'none' })
  store.recordTaskResult(task.id, { passed: true, note: '' })

  rejects(() => store.closeWork(work.id, ['nope']), /does not take up the pending item nope/)
  assert.equal(store.snapshot().includes.length, 2)
  store.closeWork(work.id, [changed.id])

  const [done, ...others] = store.snapshot().includes
  assert.deepEqual([done!.entryId, done!.workId, others.length], [changed.id, work.id, 0])
  assert.ok(done!.doneAt)
  assert.equal(store.events(work.id, 1)[0]!.type, 'work-closed')
  assert.equal(store.events(work.id, 2)[1]!.type, 'pending-released')
  rejects(() => store.releasePending(changed.id), /cannot be released/)
  rejects(() => store.dismissPending(changed.id), /is in the work “Follow up”/)
  rejects(() => store.createWork(workInput({ pending: [changed.id] })), /already in the work “Follow up”/)
  store.createWork(workInput({ title: 'Third', pending: [skipped.id] }))

  // A change after it was done is pending again; the done one stays as history.
  const again = store.replaceDecision(changed.id, { what: 'Use ulid', why: 'Sortable' })
  assert.ok(again.pendingAt)
  assert.equal(store.snapshot().includes[0]!.entryId, changed.id)
})

test('a work that still has to apply a decision takes up the one that replaces it', (t) => {
  const { store } = setup(t)
  const { changed, skipped } = leftovers(store)
  const { work, task, session } = shortWork(store, 'Follow up', [changed.id, skipped.id])
  store.submitTask(session, {
    evidence: evidenceFor(task.criteria), decisions: 'none', pendingDone: [changed.id],
  })

  const next = store.replaceDecision(changed.id, { what: 'Use ulid', why: 'Sortable' })

  assert.ok(next.pendingAt)
  assert.deepEqual(store.snapshot().includes, [
    { entryId: next.id, workId: work.id },
    { entryId: skipped.id, workId: work.id },
  ])
  // Nobody is implementing now; once the task is back, its session is told.
  const messages = () => store.snapshot().messages.filter((message) => message.text.includes('changed a pending item'))
  assert.equal(messages().length, 0)
  store.recordTaskResult(task.id, { passed: false, note: 'Broken' })
  const last = store.replaceDecision(next.id, { what: 'Use ksuid', why: 'Shorter' })
  assert.deepEqual(messages().map((message) => [message.workId, message.tileId]), [[work.id, session.tileId]])
  assert.ok(messages()[0]!.text.includes(`New id: ${last.id}`))
})

test('a task reports the pending entries it did', (t) => {
  const { store } = setup(t)
  const { changed, skipped } = leftovers(store)
  const { work, task, session } = shortWork(store, 'Follow up', [changed.id, skipped.id])
  const submit = (pendingDone?: string[]) => store.submitTask(session, {
    evidence: evidenceFor(task.criteria), decisions: 'none', ...(pendingDone ? { pendingDone } : {}),
  })
  const reported = () => store.snapshot().includes.map((include) => include.reportedBy)
  const sendBack = () => store.recordTaskResult(task.id, { passed: false, note: 'Broken' })

  rejects(() => submit([changed.id, 'nope']), /has no open pending item nope/)
  assert.deepEqual(reported(), [undefined, undefined])
  submit([changed.id, skipped.id])
  assert.deepEqual(reported(), [task.id, task.id])

  sendBack()
  submit()
  assert.deepEqual(reported(), [task.id, task.id])
  sendBack()
  store.resumeTask(task.id)
  submit([skipped.id])
  assert.deepEqual(reported(), [undefined, task.id])

  sendBack()
  store.discardTask(task.id, 'Out of scope', 'Later')
  assert.deepEqual(reported(), [undefined, undefined])
  assert.equal(store.snapshot().includes.length, 2)
  assert.equal(work.id, store.snapshot().includes[0]!.workId)
})

test('fills in what is pending and resolved when migrating a version 2 database', (t) => {
  const { databasePath } = setup(t)
  const oldPath = `${databasePath}.v2`
  const old = openWorkDatabase(oldPath, WORK_MIGRATIONS.slice(0, 2))
  const addWork = (id: string, phase: string, updatedAt: string) => old.prepare(
    `INSERT INTO works (id, work_key, title, objective, criteria, flow, phase, design, created_at, updated_at)
     VALUES (?, ?, 't', 'o', '[]', 'short', ?, '{}', '1', ?)`,
  ).run(id, id, phase, updatedAt)
  const addTask = (id: string, number: number, stage: string, updatedAt: string) => old.prepare(
    `INSERT INTO tasks (id, work_id, number, workspace_id, title, description, criteria, depends_on, stage,
     evidence, rounds, failed_rounds, created_at, updated_at)
     VALUES (?, 'open', ?, 'api', 't', '', '[]', '[]', ?, '[]', '[]', 0, '1', ?)`,
  ).run(id, number, stage, updatedAt)
  const addDecision = (id: string, workId: string, taskId: string | null, state = 'accepted', replacedBy: string | null = null) => {
    old.prepare(
      `INSERT INTO decisions (id, work_id, task_id, stage, what, why, if_wrong, author, state, replaced_by, created_at)
       VALUES (?, ?, ?, 'implement', 'w', 'y', '', 'user', ?, ?, '5')`,
    ).run(id, workId, taskId, state, replacedBy)
  }
  const addChange = (id: string, workId: string, taskId: string | null) => {
    addDecision(`before-${id}`, workId, taskId, 'replaced', id)
    addDecision(id, workId, taskId)
  }
  addWork('open', 'tasks', '9')
  addWork('closed', 'done', '2')
  addWork('closed-later', 'discarded', '9')
  addTask('T-1', 1, 'done', '2')
  addTask('T-2', 2, 'discarded', '9')
  addTask('T-3', 3, 'implement', '2')
  addChange('after-task', 'open', 'T-1')
  addChange('before-task-end', 'open', 'T-2')
  addChange('task-running', 'open', 'T-3')
  addChange('after-work', 'closed', null)
  addChange('before-work-end', 'closed-later', null)
  addDecision('not-a-change', 'closed', null)
  for (const author of ['user', 'agent']) {
    old.prepare(
      `INSERT INTO not_done (id, work_id, stage, what, reason, resume_when, author, created_at)
       VALUES (?, 'open', 'implement', 'w', 'r', 'v', ?, '5')`,
    ).run(author, author)
  }
  old.close()

  const store = createWorkStore({ databasePath: oldPath })
  const snapshot = store.snapshot()
  assert.deepEqual(
    snapshot.decisions.filter((decision) => decision.pendingAt !== undefined)
      .map((decision) => [decision.id, decision.pendingAt]),
    [['after-task', '5'], ['after-work', '5']],
  )
  assert.deepEqual(
    snapshot.notDone.map((entry) => [entry.id, entry.dismissedAt]),
    [['user', '5'], ['agent', undefined]],
  )
  assert.deepEqual(snapshot.includes, [])
  assert.ok(existsSync(`${oldPath}.v2.bak`))
  // Before the temporary folder is removed.
  store.close()
})

/** A finished work that settled a decision and left something out, and another one running in its workspace. */
function withEarlier(store: WorkStore) {
  const source = shortWork(store, 'Old export')
  const taken = store.addDecision(source.session, {
    what: 'Use int ids', why: 'Simple', ifWrong: 'Migration', areas: ['data'],
  })
  const skipped = store.addNotDone(source.session, { what: 'Export', reason: 'Later', resumeWhen: 'v2' })
  store.submitTask(source.session, { evidence: evidenceFor(source.task.criteria), decisions: 'recorded' })
  store.recordTaskResult(source.task.id, { passed: true, note: '' })
  store.closeWork(source.work.id)
  store.acceptDecision(taken.id)
  return { source, taken, skipped, ...shortWork(store, 'Running') }
}

const against = (entryId: string) => ({
  what: 'Use uuid', why: 'Merging', ifWrong: 'Migration', link: { entryId, relation: 'against' as const },
})

test('links a decision of an agent only to what other works settled', (t) => {
  const { store, open } = setup(t)
  const { work, session, taken, skipped } = withEarlier(store)
  const linked = store.addDecision(session, {
    what: 'No export', why: 'Same', ifWrong: 'Low', link: { entryId: skipped.id, relation: 'follows' },
  })
  assert.deepEqual(linked.link, { entryId: skipped.id, relation: 'follows' })

  const own = store.recordUserDecision(work.id, { what: 'Keep REST', why: 'Known' })
  const other = store.startWork(store.createWork(workInput({ flow: 'short', workspaceIds: ['docs'] })).id)
  const elsewhere = store.recordUserDecision(other.id, { what: 'Markdown', why: 'Known' })
  const before = store.snapshot()
  for (const id of ['nope', own.id, elsewhere.id, linked.id]) {
    rejects(() => store.addDecision(session, against(id)), /Use an id from decisions_search/)
  }
  rejects(
    () => store.addDecision(session, { ...against(taken.id), link: { entryId: taken.id, relation: 'x' as never } }),
    /'follows' or 'against'/,
  )
  rejects(() => store.addDecision(session, { ...against(taken.id), link: null as never }), /link must be an object/)
  assert.deepEqual(store.snapshot(), before)

  // The user's own decisions carry no link.
  const recorded = store.recordUserDecision(work.id, against(taken.id))
  assert.equal(recorded.link, undefined)
  assert.equal(store.replaceDecision(taken.id, against(skipped.id)).link, undefined)
  rejects(() => store.addDecision(session, against(taken.id)), /already replaced\. Search again with decisions_search/)
  store.close()
  assert.deepEqual(decisionOf(open(), linked.id).link, linked.link)
})

test('accepting a decision that goes against an earlier one can replace it too', (t) => {
  const { store } = setup(t)
  const { source, session, taken } = withEarlier(store)
  const kept = store.addDecision(session, against(taken.id))
  assert.equal(store.acceptDecision(kept.id).state, 'accepted')
  assert.equal(decisionOf(store, taken.id).state, 'accepted')

  const winner = store.addDecision(session, against(taken.id))
  assert.equal(store.acceptDecision(winner.id, true).state, 'accepted')
  const old = decisionOf(store, taken.id)
  const replacement = decisionOf(store, old.replacedBy!)
  assert.deepEqual(
    [old.state, replacement.workId, replacement.taskId, replacement.author, replacement.state],
    ['replaced', source.work.id, source.task.id, 'user', 'accepted'],
  )
  assert.deepEqual([replacement.what, replacement.why], ['Use uuid', 'Merging'])
  // Its work is finished, so a new one has to put it into practice.
  assert.ok(replacement.pendingAt)
})

test('changes nothing when there is no earlier decision to replace', (t) => {
  const { store } = setup(t)
  const { session, taken, skipped } = withEarlier(store)
  const plain = store.addDecision(session, { what: 'Cache it', why: 'Speed', ifWrong: 'Stale' })
  const follows = store.addDecision(session, {
    ...against(taken.id), link: { entryId: taken.id, relation: 'follows' },
  })
  const leftOut = store.addDecision(session, against(skipped.id))
  const late = store.addDecision(session, against(taken.id))
  store.replaceDecision(taken.id, { what: 'Use ulid', why: 'Sortable' })
  const before = store.snapshot()

  rejects(() => store.acceptDecision(plain.id, true), /does not go against/)
  rejects(() => store.acceptDecision(follows.id, true), /does not go against/)
  rejects(() => store.acceptDecision(leftOut.id, true), /something left out/)
  rejects(() => store.acceptDecision(late.id, true), /already replaced/)
  rejects(() => store.acceptDecision(late.id, 'yes' as never), /true or false/)
  assert.deepEqual(store.snapshot(), before)
})

test('makes general what the user had decided when migrating a version 4 database', (t) => {
  const { databasePath } = setup(t)
  const oldPath = `${databasePath}.v4`
  const old = openWorkDatabase(oldPath, WORK_MIGRATIONS.slice(0, 4))
  old.exec(`
    INSERT INTO works (id, work_key, title, objective, criteria, flow, phase, design, created_at, updated_at)
    VALUES ('w', 'OLD', 'Old', 'Old', '[]', 'full', 'done', '{}', 'at', 'at');
    INSERT INTO questions (work_id, stage, text, context, options, created_at)
    VALUES ('w', 'design', 'Q', '', '[]', 'at');
  `)
  const add = old.prepare(
    `INSERT INTO decisions (id, work_id, stage, what, why, if_wrong, author, state, created_at)
     VALUES (?, 'w', ?, ?, '', '', ?, 'accepted', ?)`,
  )
  add.run('user', 'design', 'Use REST', 'user', '1')
  add.run('added', 'design', 'Add the workspace web to the work', 'user', '2')
  add.run('left', 'design', 'Leave the workspace docs out of the work', 'user', '3')
  add.run('later', 'implement', 'Add the workspace switcher', 'user', '4')
  add.run('agent', 'design', 'Use int', 'agent', '5')
  old.close()

  const store = createWorkStore({ databasePath: oldPath })
  assert.deepEqual(
    store.snapshot().decisions.map((decision) => [decision.id, decision.areas]),
    [['user', []], ['added', undefined], ['left', undefined], ['later', []], ['agent', undefined]],
  )
  assert.equal(store.snapshot().questions[0]!.areas, undefined)
  assert.ok(existsSync(`${oldPath}.v4.bak`))
  // Before the temporary folder is removed.
  store.close()
})

test('keeps the areas when a decision is replaced or a question answered', (t) => {
  const { store } = setup(t)
  const { work, session } = inDesign(store)
  const decide = (what: string, areas?: WorkArea[]) => store.addDecision(session, {
    what, why: 'y', ifWrong: 'i', ...(areas === undefined ? {} : { areas }),
  })

  const first = decide('one', ['ux', 'ui'])
  assert.deepEqual(first.areas, ['ux', 'ui'])
  assert.deepEqual(store.replaceDecision(first.id, { what: 'new', why: 'y' }).areas, ['ux', 'ui'])
  assert.deepEqual(store.replaceDecision(decide('two').id, { what: 'new', why: 'y' }).areas, [])
  assert.deepEqual(store.recordUserDecision(work.id, { what: 'mine', why: 'y' }).areas, [])

  const asked = store.addQuestion(session, { text: 'Which?', context: '', options: [], areas: ['data'] })
  assert.deepEqual(asked.areas, ['data'])
  store.addQuestion(session, { text: 'Where?', context: '', options: [] })
  store.answerQuestion(asked.id, 'this')
  store.answerQuestion('P2', 'there')
  const areasOf = (start: string) => store.snapshot().decisions.find((decision) => decision.what.startsWith(start))!.areas
  assert.deepEqual([areasOf('Which?'), areasOf('Where?')], [['data'], []])

  store.submitDesign(session, design({ missingWorkspaces: [{ workspaceId: 'docs', reason: 'Manual' }] }))
  store.resolveMissingWorkspace(work.id, 'docs', 'left-out')
  assert.equal(areasOf('Leave the workspace'), undefined)
})

test('takes one or two known areas from an agent, each once', (t) => {
  const { store } = setup(t)
  const { session } = inDesign(store)
  const decide = (areas: unknown) => store.addDecision(session, {
    what: 'w', why: 'y', ifWrong: 'i', areas: areas as WorkArea[],
  })

  assert.deepEqual(decide(['api', 'data', 'api']).areas, ['api', 'data'])
  assert.equal(decide([]).areas, undefined)
  const before = store.snapshot()
  for (const areas of [['frontend'], ['ui', 'ux', 'api'], 'ui', [1]]) {
    rejects(() => decide(areas), /at most 2 of: ui, ux, rules, assets, data, api, server, platform, security, performance, code, testing, infra/)
    rejects(() => store.addQuestion(session, { text: 'Q', context: '', options: [], areas: areas as WorkArea[] }), /at most 2 of/)
  }
  assert.deepEqual(store.snapshot(), before)
})

test('links by an abbreviated id when it stands for one entry', (t) => {
  const { store, databasePath } = setup(t)
  const { session, taken, skipped } = withEarlier(store)

  assert.equal(store.addDecision(session, against(taken.id.slice(0, 8))).link!.entryId, taken.id)
  assert.equal(store.addDecision(session, against(skipped.id.slice(0, 13))).link!.entryId, skipped.id)
  rejects(() => store.addDecision(session, against(taken.id.slice(0, 7))), /Use an id from decisions_search/)
  rejects(() => store.addDecision(session, against('%%%%%%%%')), /Use an id from decisions_search/)

  const raw = new DatabaseSync(databasePath)
  const rename = (table: string, from: string, to: string) => (
    raw.prepare(`UPDATE ${table} SET id = ? WHERE id = ?`).run(to, from)
  )
  rename('decisions', taken.id, 'abcdefgh')
  rename('not_done', skipped.id, 'abcdefgh-2')
  raw.close()

  // The whole id wins over the ones that begin like it.
  assert.equal(store.addDecision(session, against('abcdefgh')).link!.entryId, 'abcdefgh')
  const other = new DatabaseSync(databasePath)
  other.prepare("UPDATE decisions SET id = 'abcdefgh-1' WHERE id = 'abcdefgh'").run()
  other.close()
  rejects(() => store.addDecision(session, against('abcdefgh')), /Several entries start with abcdefgh.+abcdefgh-1, abcdefgh-2/)
})

test('opens a version 3 database with decisions that have no link', (t) => {
  const { databasePath } = setup(t)
  const oldPath = `${databasePath}.v3`
  const old = openWorkDatabase(oldPath, WORK_MIGRATIONS.slice(0, 3))
  old.exec(`
    INSERT INTO works (id, work_key, title, objective, criteria, flow, phase, design, created_at, updated_at)
    VALUES ('w', 'OLD', 'Old', 'Old', '[]', 'short', 'done', '{}', 'at', 'at');
    INSERT INTO decisions (id, work_id, stage, what, why, if_wrong, author, state, created_at)
    VALUES ('d', 'w', 'implement', 'Use int', 'Simple', '', 'agent', 'to-review', 'at');
  `)
  old.close()

  const store = createWorkStore({ databasePath: oldPath })
  assert.equal(store.snapshot().decisions[0]!.link, undefined)
  assert.equal(store.acceptDecision('d').state, 'accepted')
  assert.ok(existsSync(`${oldPath}.v3.bak`))
  // Before the temporary folder is removed.
  store.close()
})

const found = { environmentId: 'client-a', found: true, detail: 'Client 42 has two addresses' }
const notFound = { environmentId: 'client-b', found: false, detail: 'Create a client with two addresses' }

/** A task waiting to be tested, of a work with two environments. */
function inTest(store: WorkStore) {
  const { work, session } = inDesign(store, { environmentIds: ['client-a', 'client-b'] })
  store.submitDesign(session, design({ tasks: [designTask(1, { data: [found, notFound] })] }))
  store.approveDesign(work.id)
  const task = store.snapshot().tasks[0]!
  const implementer = openSession(store, work.id, 'implement', 'impl', task)
  const submit = () => store.submitTask(implementer, { evidence: evidenceFor(task.criteria), decisions: 'none' })
  submit()
  const tester = (environmentId: string) => store.registerSession({
    tileId: `test-${environmentId}`,
    workspaceId: task.workspaceId,
    provider: 'claude',
    workId: work.id,
    taskId: task.id,
    stage: 'test',
    environmentId,
    worktreeRoot: `/worktrees/${environmentId}`,
  })
  return { work, task, implementer, submit, tester }
}

const taskOf = (store: WorkStore) => store.snapshot().tasks[0]!

test('keeps the environments of a work and changes them while it is active', (t) => {
  const { store } = setup(t)
  assert.equal('environmentIds' in store.createWork(workInput({ environmentIds: [] })), false)

  const work = store.createWork(workInput({ environmentIds: ['client-a'] }))
  assert.deepEqual(work.environmentIds, ['client-a'])
  for (const ids of [['a', 'a'], ['a b'], 'client-a', Array.from({ length: 11 }, (_, index) => `e${index}`)]) {
    const environmentIds = ids as string[]
    rejects(() => store.createWork(workInput({ environmentIds })), /at most 10 different environment ids/)
    rejects(() => store.updateWork(work.id, { environmentIds }), /at most 10 different environment ids/)
  }

  assert.deepEqual(store.updateWork(work.id, { workspaceIds: ['api'] }).environmentIds, ['client-a'])
  store.startWork(work.id)
  assert.deepEqual(store.updateWork(work.id, { environmentIds: ['client-b', 'client-a'] }).environmentIds, ['client-b', 'client-a'])
  assert.equal(store.updateWork(work.id, { environmentIds: [] }).environmentIds, undefined)
  store.discardWork(work.id, 'no')
  rejects(() => store.updateWork(work.id, { environmentIds: ['client-a'] }), /can no longer change/)
})

test('takes design data only for environments of the work, each once, and gives it to the task', (t) => {
  const { store } = setup(t)
  const { work, session } = inDesign(store, { environmentIds: ['client-a', 'client-b'] })
  const submit = (data: unknown) => store.submitDesign(session, design({
    tasks: [designTask(1, { data: data as never })],
  }))

  rejects(() => submit([{ ...found, environmentId: 'client-c' }]), /client-c is not one of the work/)
  rejects(() => submit([found, found]), /twice/)
  rejects(() => submit([{ ...found, detail: ' ' }]), /data detail is required/)
  rejects(() => submit([{ ...found, detail: 'x'.repeat(4_001) }]), /too long/)
  rejects(() => submit([{ ...found, found: 'yes' }]), /true or false/)
  assert.equal('data' in submit([]).design.tasks[0]!, false)

  assert.deepEqual(submit([found, notFound]).design.tasks[0]!.data, [found, notFound])
  store.approveDesign(work.id)
  assert.deepEqual(taskOf(store).data, [found, notFound])
})

test('gives an environment only to a test session', (t) => {
  const { store, open } = setup(t)
  const { task, implementer, submit, tester } = inTest(store)

  store.recordTaskResult(task.id, { passed: false, note: 'Again' })
  rejects(() => store.registerSession({ ...implementer, environmentId: 'client-a' }), /Only a test session/)
  submit()
  rejects(() => tester('not valid'), /Invalid environment id/)
  const session = tester('client-c')
  assert.deepEqual([session.environmentId, session.worktreeRoot], ['client-c', '/worktrees/client-c'])
  assert.equal('environmentId' in implementer, false)
  assert.equal('worktreeRoot' in implementer, false)
  store.close()

  assert.deepEqual(open().getSession(task.workspaceId, 'test-client-c'), session)
})

test('records one result per environment and leaves the stage to the user', (t) => {
  const { store } = setup(t)
  const { work, task, implementer, tester } = inTest(store)
  const a = tester('client-a')
  const b = tester('client-b')
  const report = (session: WorkSession, outcome: string, detail = 'Opened client 42') => store.submitTrial(session, {
    environmentName: session.environmentId?.toUpperCase() ?? 'none', outcome: outcome as never, detail,
  })
  const plain = openSession(store, work.id, 'test', 'plain', task)

  rejects(() => report(plain, 'passed'), /test session with an environment/)
  rejects(() => report({ ...implementer, environmentId: 'client-a' }, 'passed'), /test session with an environment/)
  rejects(() => report(a, 'ok'), /outcome must be one of: passed, failed, not-tried/)
  rejects(() => report(a, 'passed', ' '), /detail is required/)

  report(a, 'failed')
  report(b, 'not-tried')
  const tried = report(a, 'passed', 'Works now')
  assert.equal(tried.stage, 'test')
  assert.deepEqual(
    tried.trials!.map(({ environmentId, environmentName, outcome, detail }) => [environmentId, environmentName, outcome, detail]),
    [['client-b', 'CLIENT-B', 'not-tried', 'Opened client 42'], ['client-a', 'CLIENT-A', 'passed', 'Works now']],
  )
  const [event] = store.events(work.id, 1)
  assert.deepEqual([event!.type, event!.author, event!.taskId], ['task-tried', 'agent', task.id])

  // Without a failed result the user has to say why.
  rejects(() => store.recordTaskResult(task.id, { passed: false, note: '' }), /note is required/)
  const passed = store.recordTaskResult(task.id, { passed: true, note: '' })
  assert.equal(passed.trials, undefined)
  assert.deepEqual(passed.rounds[0]!.trials, tried.trials)
  rejects(() => report(a, 'passed'), /is in review, not in test/)
  assert.equal('trials' in store.recordTaskResult(task.id, { passed: true, note: '' }).rounds[1]!, false)
})

test('tries a task in several environments and sends every result back to one fix', (t) => {
  const { store } = setup(t)
  const { task, submit, tester } = inTest(store)
  const own = tester('client-a')
  const other = tester('client-c')
  store.submitTrial(own, { environmentName: 'Client A', outcome: 'failed', detail: 'Client 42: the list is empty' })
  store.submitTrial(other, { environmentName: 'Client C', outcome: 'passed', detail: 'Client 7: both addresses show' })

  const back = store.recordTaskResult(task.id, { passed: false, note: '' })
  assert.deepEqual([back.stage, back.trials, back.rounds[0]!.trials!.length], ['implement', undefined, 2])
  assert.equal(store.pendingMessages()[0]!.text, [
    `Yira: ${task.id} did not pass the test.`,
    'Results by environment:\n- Client A: failed. Client 42: the list is empty\n- Client C: passed. Client 7: both addresses show',
    'Make one fix that works for all these environments and submit the task again with task_submit.',
  ].join('\n\n'))

  const again = submit()
  assert.deepEqual([again.stage, again.trials], ['test', undefined])
  assert.deepEqual(again.rounds, back.rounds)
})

test('migrates a database without environments keeping what it had', (t) => {
  const { databasePath } = setup(t)
  const oldPath = `${databasePath}.v6`
  const old = openWorkDatabase(oldPath, WORK_MIGRATIONS.slice(0, 6))
  old.exec(`
    INSERT INTO works (id, work_key, title, objective, criteria, flow, phase, design, created_at, updated_at)
    VALUES ('w', 'OLD', 'Old', 'Old', '[]', 'short', 'tasks', '{}', 'at', 'at');
    INSERT INTO tasks (id, work_id, number, workspace_id, title, description, criteria, depends_on, stage, evidence,
      rounds, failed_rounds, created_at, updated_at)
    VALUES ('OLD-1', 'w', 1, 'api', 'T', '', '[]', '[]', 'test', '[]', '[]', 0, 'at', 'at');
    INSERT INTO sessions (workspace_id, tile_id, provider, work_id, task_id, stage, opened_at)
    VALUES ('api', 'tile', 'claude', 'w', 'OLD-1', 'test', 'at');
  `)
  old.close()

  const store = createWorkStore({ databasePath: oldPath })
  const { works, tasks, sessions } = store.snapshot()
  assert.equal('environmentIds' in works[0]!, false)
  assert.equal('data' in tasks[0]! || 'trials' in tasks[0]!, false)
  assert.equal('environmentId' in sessions[0]! || 'worktreeRoot' in sessions[0]!, false)
  assert.deepEqual(store.updateWork('w', { environmentIds: ['client-a'] }).environmentIds, ['client-a'])
  assert.ok(existsSync(`${oldPath}.v6.bak`))
  // Before the temporary folder is removed.
  store.close()
})

test('keeps the answers and what is owed to the test of each environment apart', (t) => {
  const { store } = setup(t)
  const { work, task, tester } = inTest(store)
  const a = tester('client-a')
  const b = tester('client-b')
  const ask = (session: WorkSession, question: string) => (
    store.addQuestion(session, { text: question, context: '', options: [] }).id
  )
  const owed = () => store.pendingMessages().map((message) => [message.questionId, message.tileId])
  const open = (environmentId: string | undefined, tileId: string) => store.registerSession({
    tileId, workspaceId: task.workspaceId, provider: 'claude', workId: work.id, taskId: task.id, stage: 'test',
    ...(environmentId ? { environmentId } : {}),
  })

  const first = ask(a, 'Which client?')
  store.answerQuestion(first, '42')
  assert.deepEqual(owed(), [[first, a.tileId]])

  // Neither another environment nor a session without one takes it.
  open('client-b', 'b-again')
  open(undefined, 'plain')
  assert.deepEqual(owed(), [[first, a.tileId]])

  const second = ask(a, 'Which screen?')
  store.removeSession(a.workspaceId, a.tileId)
  store.answerQuestion(second, 'List')
  assert.deepEqual(owed(), [[first, a.tileId], [second, a.tileId]])
  open('client-b', 'b-third')
  assert.deepEqual(owed(), [[first, a.tileId], [second, a.tileId]])
  open('client-a', 'a-again')
  assert.deepEqual(owed(), [[first, 'a-again'], [second, 'a-again']])

  const third = ask(b, 'Which file?')
  store.answerQuestion(third, 'CSV')
  assert.deepEqual(owed().at(-1), [third, 'b-third'])
})

const passing = (subject: string) => ({ outcome: 'passed' as const, subject, detail: 'Ran it' })
const defect = { outcome: 'failed' as const, subject: 'Empty list crashes', detail: 'list.ts:12 reads the first item' }

/** A task waiting to be tested, with its implementation and test sessions. */
function inCheck(store: WorkStore, criteria = ['Lists clients', 'Has tests']) {
  const { work, tasks } = withTasks(store, [designTask(1, { criteria })])
  const task = tasks[0]!
  const implementer = openSession(store, work.id, 'implement', 'impl', task)
  const submit = () => store.submitTask(implementer, { evidence: evidenceFor(task.criteria), decisions: 'none' })
  submit()
  const checker = (stage: WorkStage, tileId: string) => openSession(store, work.id, stage, tileId, task)
  return { work, task, submit, checker }
}

test('keeps the bots of a work and changes them while it is active', (t) => {
  const { store } = setup(t)
  assert.equal('bots' in store.createWork(workInput({ bots: {} })), false)

  const work = store.createWork(workInput({ bots: { test: { botId: 'bot-tester' } } }))
  assert.deepEqual(work.bots, { test: { botId: 'bot-tester' } })
  for (const value of [null, 'bot-tester', { test: { botId: 'not valid!' } }, { review: { workspaces: { api: 3 } } }]) {
    const bots = value as never
    rejects(() => store.createWork(workInput({ bots })), /bots must give each stage/)
    rejects(() => store.updateWork(work.id, { bots }), /bots must give each stage/)
  }

  store.startWork(work.id)
  const review = { review: { botId: 'bot-reviewer', workspaces: { web: null } } }
  assert.deepEqual(store.updateWork(work.id, { bots: review }).bots, review)
  assert.deepEqual(store.updateWork(work.id, { workspaceIds: ['api'] }).bots, review)
  assert.equal(store.updateWork(work.id, { bots: {} }).bots, undefined)
  store.discardWork(work.id, 'no')
  rejects(() => store.updateWork(work.id, { bots: review }), /can no longer change/)
})

test('keeps a report without failures for the user, until the task moves', (t) => {
  const { store } = setup(t)
  const { work, task, checker } = inCheck(store)
  const tester = store.registerSession({
    tileId: 'test', workspaceId: task.workspaceId, provider: 'codex', botId: 'bot-tester', botName: 'Tester',
    workId: work.id, taskId: task.id, stage: 'test',
  })
  assert.deepEqual([tester.botId, tester.botName], ['bot-tester', 'Tester'])
  const results = [
    passing(' lists CLIENTS '),
    { outcome: 'not-tried' as const, subject: 'Has tests', detail: 'No runner' },
    { outcome: 'note' as const, subject: 'Slow', detail: 'Takes a while' },
  ]
  store.submitReport(tester, { summary: 'First', results })
  const reported = store.submitReport(tester, { summary: 'All good', results })

  assert.deepEqual([reported.stage, reported.rounds, reported.failedRounds], ['test', [], 0])
  const { at, ...report } = reported.report!
  assert.ok(at >= tester.openedAt)
  assert.deepEqual(report, {
    summary: 'All good',
    results: [{ ...results[0], subject: 'lists CLIENTS' }, results[1], results[2]],
    provider: 'codex',
    botId: 'bot-tester',
    botName: 'Tester',
  })
  const [event] = store.events(work.id, 1)
  assert.deepEqual([event!.type, event!.author, event!.taskId], ['task-reported', 'agent', task.id])
  assert.deepEqual(store.pendingMessages(), [])

  const passed = store.recordTaskResult(task.id, { passed: true, note: '' })
  assert.deepEqual([passed.stage, passed.report], ['review', undefined])
  assert.deepEqual(passed.rounds[0]!.report, reported.report)

  // A review does not have to cover the criteria, and the user still explains why it goes back.
  const reviewer = checker('review', 'review')
  assert.equal('botId' in reviewer, false)
  store.submitReport(reviewer, { summary: 'Fine', results: [{ outcome: 'note', subject: 'Naming', detail: 'list.ts:3' }] })
  rejects(() => store.recordTaskResult(task.id, { passed: false, note: '' }), /note is required/)
  const back = store.recordTaskResult(task.id, { passed: false, note: 'Rename it' })
  assert.deepEqual([back.stage, back.report, back.rounds[1]!.report!.summary], ['implement', undefined, 'Fine'])
  assert.match(store.pendingMessages()[0]!.text, /Rename it\n\nFrom the report:\n- note: Naming\n  list\.ts:3\n\n/)
})

test('sends a task back by itself when a report has a failure, and stops it the second time', (t) => {
  const { store } = setup(t)
  const { work, task, submit, checker } = inCheck(store)
  const report = (session: WorkSession) => store.submitReport(session, {
    summary: 'It crashes',
    results: [
      passing('Lists clients'),
      { ...defect, subject: 'Has tests' },
      { outcome: 'note', subject: 'Slow', detail: 'Takes a while' },
    ],
  })

  const first = report(checker('test', 'first'))
  assert.deepEqual(
    [first.stage, first.failedRounds, first.evidence, first.report],
    ['implement', 1, [], undefined],
  )
  const [round] = first.rounds
  assert.deepEqual([round!.stage, round!.passed, round!.note, round!.report!.results.length], ['test', false, 'It crashes', 3])
  assert.equal(round!.report!.at, round!.at)
  const [event] = store.events(work.id, 1)
  assert.deepEqual([event!.type, event!.author, event!.detail], ['task-failed', 'agent', `${task.id} test`])
  const [message] = store.pendingMessages()
  assert.equal(message!.tileId, 'impl')
  assert.equal(message!.text, [
    `Yira: ${task.id} did not pass the test.`,
    'It crashes',
    'From the report:\n- failed: Has tests\n  list.ts:12 reads the first item\n- note: Slow\n  Takes a while',
    'Fix it and submit the task again with task_submit.',
  ].join('\n\n'))
  store.markMessageDelivered(message!.id)

  submit()
  const second = report(checker('test', 'second'))
  assert.deepEqual([second.stage, second.failedRounds, second.rounds.length], ['implement', 2, 2])
  assert.deepEqual(store.pendingMessages(), [])
})

test('rejects a report for each reason', (t) => {
  const { store } = setup(t)
  const { task, submit, checker } = inCheck(store)
  const tester = checker('test', 'test')
  const send = (session: WorkSession, results: unknown, summary = 's') => (
    store.submitReport(session, { summary, results: results as never })
  )
  const all = task.criteria.map(passing)

  rejects(() => send(tester, all, ' '), /summary is required/)
  rejects(() => send(tester, []), /at least one result/)
  rejects(() => send(tester, Array.from({ length: 41 }, () => defect)), /too many items/)
  rejects(() => send(tester, [{ ...defect, outcome: 'ok' }]), /outcome must be one of: passed, failed, not-tried, note/)
  rejects(() => send(tester, [{ ...defect, subject: '' }]), /subject is required/)
  rejects(() => send(tester, [{ ...defect, detail: '' }]), /detail is required/)
  rejects(() => send(tester, [passing('Lists clients'), { ...defect, outcome: 'note', subject: 'Has tests' }]), /in subject: Has tests$/)
  rejects(() => send(tester, [defect]), /Lists clients \| Has tests/)
  rejects(() => send({ ...tester, environmentId: 'client-a' }, all), /review, or a test without an environment/)
  rejects(() => send({ ...tester, stage: 'implement' }, all), /review, or a test without an environment/)
  rejects(() => send({ ...tester, stage: 'review' }, all), /is in test, not in review/)
  assert.equal(taskOf(store).report, undefined)

  store.recordTaskResult(task.id, { passed: false, note: 'Again' })
  submit()
  rejects(() => send(tester, all), new RegExp(`This session tested an earlier version of ${task.id}\\. Ask the user to open a new test\\.`))
  assert.equal(send(checker('test', 'new'), all).report!.results.length, 2)
})

test('adds the session bots and reports to a database without them', (t) => {
  const { databasePath } = setup(t)
  const oldPath = `${databasePath}.v8`
  const old = openWorkDatabase(oldPath, WORK_MIGRATIONS.slice(0, 8))
  old.exec(`
    INSERT INTO works (id, work_key, title, objective, criteria, flow, phase, design, created_at, updated_at)
    VALUES ('w', 'OLD', 'Old', 'Old', '[]', 'short', 'tasks', '{}', 'at', 'at');
    INSERT INTO tasks (id, work_id, number, workspace_id, title, description, criteria, depends_on, stage, evidence,
      rounds, failed_rounds, created_at, updated_at)
    VALUES ('OLD-1', 'w', 1, 'api', 'T', '', '[]', '[]', 'test', '[]', '[]', 0, 'at', 'at');
    INSERT INTO sessions (workspace_id, tile_id, provider, work_id, task_id, stage, opened_at)
    VALUES ('api', 'tile', 'claude', 'w', 'OLD-1', 'test', 'at');
  `)
  old.close()

  const store = createWorkStore({ databasePath: oldPath })
  const { works, tasks, sessions } = store.snapshot()
  assert.deepEqual([works[0]!.title, tasks[0]!.stage, sessions[0]!.tileId], ['Old', 'test', 'tile'])
  assert.equal('bots' in works[0]! || 'report' in tasks[0]! || 'botId' in sessions[0]! || 'botName' in sessions[0]!, false)
  assert.deepEqual(store.updateWork('w', { bots: { test: { botId: 'bot-tester' } } }).bots, { test: { botId: 'bot-tester' } })
  assert.ok(existsSync(`${oldPath}.v8.bak`))
  // Before the temporary folder is removed.
  store.close()
})

test('rejects the result of a test opened before the last round', (t) => {
  const { store } = setup(t)
  const { task, submit, tester } = inTest(store)
  const old = tester('client-a')
  const report = (session: WorkSession) => store.submitTrial(session, {
    environmentName: 'Client A', outcome: 'passed', detail: 'Ran it',
  })

  store.recordTaskResult(task.id, { passed: false, note: 'Crashes' })
  submit()
  rejects(() => report(old), new RegExp(`This session tested an earlier version of ${task.id}\\. Ask the user to open a new test\\.`))
  assert.equal(taskOf(store).trials, undefined)
  assert.equal(report(tester('client-a')).trials!.length, 1)
})
