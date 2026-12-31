import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { EMPTY_WORK_SNAPSHOT, type Work, type WorkSnapshot, type WorkTask } from '@shared/work'
import { DEFAULT_USER_SETTINGS } from '@shared/types'
import type { WorkApi } from '@shared/workApi'
import { initializeI18n } from '../../i18n'
import { clickButton, flushReact, installTestDom } from '../../testing/testDom'
import type { WorkScreenProps } from './WorkScreen'

const document = installTestDom()
// The menus measure their button to place the list.
Object.assign(Object.getPrototypeOf(document.createElement('div')), {
  getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }),
})
// The SVG elements of the graph need a style object too.
const createElementNS = document.createElementNS.bind(document)
document.createElementNS = (namespace: string, name: string) => {
  const element = createElementNS(namespace, name)
  element.style = { setProperty: (property: string, value: string) => { element.style[property] = value } }
  return element
}

await initializeI18n('en')

const ReactDOM = await import('react-dom/client')
const { AppDialogHost } = await import('../AppDialogHost')
const { WorkScreen } = await import('./WorkScreen')

const workspaces = [{ id: 'legacy', name: 'legacy' }, { id: 'web', name: 'web' }]

const work: Work = {
  id: 'w', key: 'CLI', title: 'Customer signup', objective: 'Sign customers up', criteria: ['Works'],
  workspaceIds: ['legacy'], flow: 'short', phase: 'tasks', createdAt: '', updatedAt: '',
  design: { status: 'pending', summary: '', contract: '', tasks: [], missingWorkspaces: [] },
}

const task: WorkTask = {
  id: 'CLI-1', workId: 'w', workspaceId: 'legacy', title: 'Rules', description: '', criteria: ['Tested'],
  dependsOn: [], stage: 'implement', evidence: [], rounds: [], failedRounds: 0, createdAt: '', updatedAt: '',
}

const snapshot: WorkSnapshot = {
  ...EMPTY_WORK_SNAPSHOT,
  works: [work],
  tasks: [task, { ...task, id: 'CLI-2', title: 'Endpoint', dependsOn: ['CLI-1'] }],
  questions: [{
    id: 'P1', workId: 'w', stage: 'implement', text: 'Repeated id?', context: '', options: ['Reject', 'Warn'],
    recommended: 'Reject', createdAt: '', taskIds: ['CLI-1'],
  }],
}

function fakeApi(data: WorkSnapshot, failure?: string) {
  const calls: unknown[][] = []
  const record = (name: string) => async (...args: unknown[]) => {
    calls.push([name, ...args])
    if (failure) throw new Error(failure)
    return { workspaceId: 'legacy', tileId: 'tile-1', provider: 'claude' }
  }
  const api = new Proxy({} as Record<string, unknown>, {
    get: (target, name: string) => {
      if (name === 'snapshot') return async () => data
      if (name === 'onChanged') return () => () => undefined
      return target[name] ??= record(name)
    },
  }) as unknown as WorkApi
  return { api, calls }
}

async function mount(api: WorkApi, props: Partial<WorkScreenProps> = {}) {
  const container = document.createElement('div') as HTMLElement
  document.body.appendChild(container as never)
  const root = ReactDOM.createRoot(container)
  root.render(
    <>
      <WorkScreen
        api={api}
        workspaces={workspaces}
        sessions={[]}
        providers={['claude']}
        defaults={DEFAULT_USER_SETTINGS.work}
        onOpenSession={() => undefined}
        {...props}
      />
      <AppDialogHost />
    </>,
  )
  await flushReact()
  return {
    text: () => container.textContent ?? '',
    buttons: (label: string) => Array.from(container.getElementsByTagName('button'))
      .filter((button) => button.textContent === label),
    unmount: async () => {
      root.unmount()
      container.parentNode?.removeChild(container)
      await flushReact()
    },
  }
}

test('explains what a work is when there is none', async () => {
  const view = await mount(fakeApi(EMPTY_WORK_SNAPSHOT).api)
  assert.match(view.text(), /split into stages and tasks/)
  assert.equal(view.buttons('New work').length, 2)

  await clickButton('New work')
  assert.match(view.text(), /Who does each stage/)
  assert.match(view.text(), /Add a title\./)
  await view.unmount()
})

test('lists what waits for the user and the stage columns, and answers a question', async () => {
  const { api, calls } = fakeApi(snapshot)
  const view = await mount(api)

  assert.match(view.text(), /1 waiting for you/)
  assert.match(view.text(), /Blocks CLI-1 in legacy\./)
  assert.match(view.text(), /Not applicable/)
  assert.match(view.text(), /Later: CLI-2, waits for CLI-1/)

  await clickButton('Reject(recommended)')
  assert.deepEqual(calls, [['answerQuestion', 'P1', 'Reject']])
  await view.unmount()
})

test('shows a failed action until it is closed', async () => {
  const view = await mount(fakeApi(snapshot, 'Question already answered').api)
  await clickButton('Warn')
  assert.match(view.text(), /Question already answered/)

  const dismiss = Array.from(document.body.getElementsByTagName('button') as ArrayLike<Element>)
    .find((button) => button.getAttribute('aria-label') === 'Dismiss error')!
  dismiss.dispatchEvent(new Event('click', { bubbles: true }))
  await flushReact()
  assert.doesNotMatch(view.text(), /Question already answered/)
  await view.unmount()
})

test('opens an agent for a task and goes to its session, but not for a blocked one', async () => {
  const { api, calls } = fakeApi(snapshot)
  const opened: string[][] = []
  const view = await mount(api, { initialWorkId: 'w', onOpenSession: (...args) => opened.push(args) })

  assert.match(view.text(), /Waits for CLI-1/)
  assert.equal(view.buttons('Open agent').length, 1)
  await clickButton('Open agent')
  assert.deepEqual(calls, [['openSession', { workId: 'w', taskId: 'CLI-1', provider: 'claude' }]])
  assert.deepEqual(opened, [['legacy', 'tile-1']])
  await view.unmount()
})

test('records a passed check and asks for a note to send a task back', async () => {
  const { api, calls } = fakeApi({ ...snapshot, questions: [], tasks: [{ ...task, stage: 'test' }] })
  const view = await mount(api, { initialWorkId: 'w' })

  await clickButton('Passed')
  assert.deepEqual(calls.pop(), ['recordTaskResult', 'CLI-1', { passed: true, note: '' }])

  await clickButton('Implement again')
  assert.match(document.body.textContent, /What failed\?/)
  assert.equal(calls.length, 0)
  await clickButton('Cancel')
  assert.equal(calls.length, 0)
  await view.unmount()
})

test('does not approve a design while a missing workspace is undecided', async () => {
  const design: Work = {
    ...work,
    flow: 'full',
    phase: 'design',
    design: {
      status: 'submitted', summary: 'Summary', contract: 'POST /customers',
      tasks: [{ number: 1, workspaceId: 'legacy', title: 'Rules', description: '', criteria: [], dependsOn: [] }],
      missingWorkspaces: [{ workspaceId: 'web', reason: 'The form lives there' }],
    },
  }
  const { api, calls } = fakeApi({ ...EMPTY_WORK_SNAPSHOT, works: [design] })
  const view = await mount(api, { initialWorkId: 'w' })

  assert.match(view.text(), /First decide what to do with the missing workspaces\./)
  assert.ok(view.buttons('Approve design')[0].hasAttribute('disabled'))
  await clickButton('Add web')
  assert.deepEqual(calls, [['resolveMissingWorkspace', 'w', 'web', 'added']])
  await view.unmount()
})

/** Fires an event on the first element with that attribute value. */
async function fire(attribute: string, value: string, type: string, init: Record<string, unknown> = {}): Promise<void> {
  const element = Array.from(document.body.getElementsByTagName('*') as ArrayLike<Element>)
    .find((candidate) => candidate.getAttribute(attribute) === value)
  assert.ok(element, `missing ${attribute}=${value}`)
  element.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), init))
  await flushReact()
}

const options = () => Array.from(document.body.getElementsByTagName('div') as ArrayLike<Element>)
  .filter((element) => element.getAttribute('role') === 'option')

async function clickOption(label: string): Promise<void> {
  const option = options().find((element) => element.textContent === label)
  assert.ok(option, `missing option ${label}`)
  option.dispatchEvent(new Event('click', { bubbles: true }))
  await flushReact()
}

/** @xmldom keeps `type` as an attribute only, and React reads the property to recognise a text field. */
async function typeIn(field: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  Object.assign(field, { type: field.getAttribute('type') || 'text', value })
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await flushReact()
}

async function typeSearch(value: string): Promise<void> {
  const search = Array.from(document.body.getElementsByTagName('input') as ArrayLike<HTMLInputElement>)
    .find((input) => input.getAttribute('aria-label') === 'Search')
  assert.ok(search, 'missing search field')
  await typeIn(search, value)
}

test('lists an answer that did not reach its session and sends it anyway', async () => {
  const { api, calls } = fakeApi({
    ...snapshot,
    questions: [],
    messages: [{ id: 'm1', workspaceId: 'legacy', tileId: 'tile-1', workId: 'w', questionId: 'P1', text: 'Reject', createdAt: '' }],
  })
  const session = {
    sessionId: 's', tileId: 'tile-1', workspaceId: 'legacy', provider: 'claude' as const, status: 'done' as const,
    startedAt: '', lastActivityAt: '',
  }
  const view = await mount(api, { sessions: [session] })

  assert.match(view.text(), /1 waiting for you/)
  assert.match(view.text(), /Answer not delivered/)
  await clickButton('Send anyway')
  assert.deepEqual(calls, [['deliverMessage', 'm1']])
  await view.unmount()
})

test('chooses workspaces from a menu and starts with the default criteria', async () => {
  const { api, calls } = fakeApi(snapshot)
  const many = Array.from({ length: 12 }, (_, index) => ({ id: `ws-${index}`, name: `Project ${index}` }))
  const view = await mount(api, { workspaces: many })
  assert.doesNotMatch(view.text(), /CLI(?!-)/)
  await clickButton('New work')
  assert.doesNotMatch(view.text(), /Project/)

  await clickButton('Choose workspaces')
  await typeSearch('project 1')
  assert.equal(options().length, 3)
  await clickOption('Project 1')
  await clickOption('Project 11')
  assert.match(view.text(), /Project 1Project 11/)
  await fire('aria-label', 'Remove Project 1', 'click')

  const [title] = Array.from(document.body.getElementsByTagName('input') as ArrayLike<HTMLInputElement>)
  const [objective] = Array.from(document.body.getElementsByTagName('textarea') as ArrayLike<HTMLTextAreaElement>)
  await typeIn(title, 'Signup')
  await typeIn(objective, 'Sign up')
  await clickButton('Save')
  assert.equal(calls[0][0], 'createWork')
  const input = calls[0][1] as { workspaceIds: string[]; criteria: string[] }
  assert.deepEqual(input.workspaceIds, ['ws-11'])
  assert.equal(input.criteria.length, 2)
  assert.match(input.criteria[0], /automated tests pass/)
  await view.unmount()
})

test('fills a new work from something left undone', async () => {
  const { api, calls } = fakeApi({
    ...snapshot,
    notDone: [{
      id: 'n1', workId: 'w', stage: 'define', what: 'Search by id', reason: 'Not in the first version',
      resumeWhen: 'Someone asks', author: 'user', createdAt: '',
    }],
  })
  const view = await mount(api, { initialWorkId: 'w' })

  await clickButton('Create work')
  const fields = Array.from(document.body.getElementsByTagName('textarea') as ArrayLike<HTMLTextAreaElement>)
  assert.equal(fields[0].defaultValue, 'Search by id\n\nNot in the first version')
  assert.match(view.text(), /New work/)
  await clickButton('Save')
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'createWork')
  await view.unmount()
})

test('shows the progress graph, follows a selected task and clears it with Escape', async () => {
  const { api } = fakeApi(snapshot)
  const view = await mount(api, { initialWorkId: 'w' })
  await clickButton('Progress')

  assert.match(view.text(), /Unblocks the most/)
  assert.match(view.text(), /Blocks CLI-1\. Waiting behind: CLI-2\./)
  assert.match(view.text(), /Longest pathCLI-1 → CLI-2/)

  await fire('data-work-node', 'CLI-2', 'click')
  assert.match(view.text(), /Unlocks/)
  assert.match(view.text(), /Available when CLI-1 finish\./)
  assert.ok(view.buttons('Open agent')[0].hasAttribute('disabled'))

  await fire('data-work-node', 'CLI-2', 'keydown', { key: 'Escape' })
  assert.doesNotMatch(view.text(), /Unlocks/)
  await view.unmount()

  // The chosen view is kept for the next work that opens.
  const again = await mount(api, { initialWorkId: 'w' })
  assert.match(again.text(), /Unblocks the most/)
  await clickButton('Stages')
  assert.doesNotMatch(again.text(), /Unblocks the most/)
  await again.unmount()
})

test('shows the evidence of the only task under the graph, and lets the user finish the work', async () => {
  const done: WorkTask = {
    ...task, stage: 'done', evidence: [{ criterion: 'Tested', evidence: 'npm test: 12 pass' }],
    rounds: [{ stage: 'test', passed: true, note: '', at: '' }],
  }
  const { api } = fakeApi({ ...snapshot, tasks: [done], questions: [] })
  const view = await mount(api, { initialWorkId: 'w' })
  await clickButton('Progress')
  assert.match(view.text(), /Criteria and evidenceTestednpm test: 12 pass/)
  assert.match(view.text(), /ChecksPassed Test\./)
  assert.equal(view.buttons('Mark as done').length, 1)

  await fire('aria-label', 'Clear selection', 'click')
  assert.doesNotMatch(view.text(), /npm test: 12 pass/)
  assert.match(view.text(), /1 task/)
  await clickButton('Stages')
  await view.unmount()
})

test('records a decision only while there is a work in progress', async () => {
  const active = await mount(fakeApi(snapshot).api)
  await clickButton('Decisions and discards0')
  await clickButton('Record decision')
  assert.equal(active.buttons('Customer signup').length, 1)
  await active.unmount()

  const finished = await mount(fakeApi({ ...snapshot, works: [{ ...work, phase: 'done' }], questions: [] }).api)
  await clickButton('Decisions and discards0')
  assert.equal(finished.buttons('Record decision').length, 0)
  assert.match(finished.text(), /while there is a work in progress/)
  await finished.unmount()
})

const decided = {
  id: 'd1', workId: 'w', taskId: 'CLI-1', stage: 'implement' as const, what: 'Keep the native dialog', why: 'It was there',
  ifWrong: 'Low', author: 'agent' as const, state: 'to-review' as const, createdAt: '2026-12-31T10:00:00.000Z',
}
const decidedLater = { ...decided, id: 'd2', what: 'Disable the button', createdAt: '2026-12-31T09:00:00.000Z' }

test('reviews decisions one after another, each with its whole text', async () => {
  const second = { ...decidedLater, why: 'Fewer clicks', ifWrong: 'Medium' }
  const { api, calls } = fakeApi({ ...snapshot, decisions: [decided, second] })
  const view = await mount(api)
  await clickButton('Decisions and discards2')
  assert.match(view.text(), /To review 2All decisions 2Not done 0/)
  assert.match(view.text(), /Keep the native dialogWhy: It was thereIf wrong: Low/)
  assert.match(view.text(), /Disable the buttonWhy: Fewer clicksIf wrong: Medium/)

  // The next one is selected after agreeing, so the keyboard can go on.
  await clickButton('Agree')
  assert.deepEqual(calls.pop(), ['acceptDecision', 'd1'])
  assert.equal(card('d2').getAttribute('aria-current'), 'true')
  await fire('data-work-entry', 'd2', 'keydown', { key: 'a' })
  assert.deepEqual(calls.pop(), ['acceptDecision', 'd2'])

  await clickButton('Agree with all')
  assert.deepEqual(calls, [['acceptDecision', 'd1'], ['acceptDecision', 'd2']])
  await view.unmount()
})

const card = (id: string) => Array.from(document.body.getElementsByTagName('li') as ArrayLike<Element>)
  .find((element) => element.getAttribute('data-work-entry') === id)!

const textareas = () => Array.from(document.body.getElementsByTagName('textarea') as ArrayLike<HTMLTextAreaElement>)

test('typing in the form of a change does not agree with the decision', async () => {
  const { api, calls } = fakeApi({ ...snapshot, decisions: [decided] })
  const view = await mount(api)
  await clickButton('Decisions and discards1')
  await fire('data-work-entry', 'd1', 'keydown', { key: 'c' })
  assert.equal(textareas().length, 2)

  textareas()[0].dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'a' }))
  await flushReact()
  // Nor does the shortcut on the card while its form is open.
  await fire('data-work-entry', 'd1', 'keydown', { key: 'a' })
  assert.deepEqual(calls, [])

  await clickButton('Cancel')
  await fire('data-work-entry', 'd1', 'keydown', { key: 'a' })
  assert.deepEqual(calls, [['acceptDecision', 'd1']])
  await view.unmount()
})

test('keeps the open form of a card while the selection moves', async () => {
  const view = await mount(fakeApi({ ...snapshot, decisions: [decided, decidedLater] }).api)
  await clickButton('Decisions and discards2')
  await changeDecision('Use our dialog')

  await fire('data-work-entry', 'd1', 'keydown', { key: 'ArrowDown' })
  assert.equal(card('d2').getAttribute('aria-current'), 'true')
  assert.equal(textareas().length, 2)
  assert.equal(textareas()[0].value, 'Use our dialog')
  await view.unmount()
})

test('goes from a replaced decision to the one in its place', async () => {
  const replaced = { ...decidedLater, state: 'replaced' as const, replacedBy: 'd1' }
  const view = await mount(fakeApi({ ...snapshot, decisions: [{ ...decided, state: 'accepted' }, replaced] }).api)
  await clickButton('Decisions and discards0')
  await fire('data-work-entry', 'd2', 'click')
  assert.equal(card('d2').getAttribute('aria-current'), 'true')

  await clickButton('Keep the native dialog')
  assert.equal(card('d1').getAttribute('aria-current'), 'true')
  await view.unmount()
})

test('shows why something was left out and offers a work for it', async () => {
  const view = await mount(fakeApi({
    ...snapshot,
    notDone: [{
      id: 'n1', workId: 'w', stage: 'define', what: 'Search by id', reason: 'Not in the first version',
      resumeWhen: 'Someone asks', author: 'user', createdAt: '',
    }],
  }).api)
  await clickButton('Decisions and discards0')
  await clickButton('Not done 1')
  assert.match(view.text(), /Search by idReason: Not in the first versionResume when: Someone asks/)
  assert.equal(view.buttons('Create work').length, 1)
  await view.unmount()
})

const leftUndone = {
  id: 'n1', workId: 'w', stage: 'define' as const, what: 'Search by id', reason: 'Not in the first version',
  resumeWhen: 'Someone asks', author: 'user' as const, createdAt: '2026-12-31T10:00:00.000Z',
}
const undoneLater = { ...leftUndone, id: 'n2', what: 'Export', createdAt: '2026-12-31T09:00:00.000Z' }

test('dismisses something left undone and moves to the next one', async () => {
  const { api, calls } = fakeApi({ ...snapshot, notDone: [leftUndone, undoneLater] })
  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Not done 2')
  assert.equal(view.buttons('Show dismissed (0)').length, 0)

  await clickButton('Dismiss')
  assert.deepEqual(calls, [['dismissNotDone', 'n1']])
  assert.equal(card('n2').getAttribute('aria-current'), 'true')
  await view.unmount()
})

test('keeps what was dismissed out of the count until asked for, and restores it', async () => {
  const { api, calls } = fakeApi({ ...snapshot, notDone: [{ ...leftUndone, dismissedAt: '2026-12-31T11:00:00.000Z' }] })
  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Not done 0')
  assert.match(view.text(), /Nothing left out\./)
  assert.doesNotMatch(view.text(), /Search by id/)

  await clickButton('Show dismissed (1)')
  assert.equal(view.buttons('Hide dismissed')[0]!.getAttribute('aria-expanded'), 'true')
  assert.match(view.text(), /Search by id/)
  assert.match(view.text(), /DismissedCustomer signup/)
  assert.equal(view.buttons('Create work').length, 0)
  assert.equal(view.buttons('Dismiss').length, 0)
  await clickButton('Restore')
  assert.deepEqual(calls, [['restoreNotDone', 'n1']])

  // Changing the view closes it.
  await clickButton('All decisions 0')
  await clickButton('Not done 0')
  assert.equal(view.buttons('Show dismissed (1)').length, 1)
  await view.unmount()
})

test('follows a restored card with the focus once it is back in the list', async (t) => {
  let data: WorkSnapshot = {
    ...snapshot,
    notDone: [leftUndone, { ...undoneLater, dismissedAt: '2026-12-31T11:00:00.000Z' }],
  }
  let changed = () => {}
  const { api } = fakeApi(data)
  const live = new Proxy(api, {
    get: (target, name) => {
      if (name === 'snapshot') return async () => data
      if (name === 'onChanged') return (callback: () => void) => { changed = callback; return () => undefined }
      return Reflect.get(target, name)
    },
  })
  // Restoring mounts the card again, so the new element is the one to watch.
  const createElement = document.createElement
  const focused: Array<string | null> = []
  document.createElement = ((...args: Parameters<typeof createElement>) => {
    const element = createElement.apply(document, args)
    element.focus = () => { focused.push(element.getAttribute('data-work-entry')) }
    return element
  }) as typeof createElement
  t.after(() => { document.createElement = createElement })

  const view = await mount(live)
  await clickButton('Decisions and discards0')
  await clickButton('Not done 1')
  await clickButton('Show dismissed (1)')
  await clickButton('Restore')
  assert.deepEqual(focused, [])

  data = { ...data, notDone: [leftUndone, undoneLater] }
  changed()
  await flushReact()
  assert.deepEqual(focused, ['n2'])
  assert.equal(card('n2').getAttribute('aria-current'), 'true')
  assert.match(view.text(), /Not done 2/)
  assert.equal(view.buttons('Hide dismissed').length, 0)
  await view.unmount()
})

test('keeps a dismissed item in the history of its work, without offering a work for it', async () => {
  const view = await mount(fakeApi({
    ...snapshot, notDone: [{ ...leftUndone, dismissedAt: '2026-12-31T11:00:00.000Z' }],
  }).api, { initialWorkId: 'w' })
  assert.match(view.text(), /Search by idDismissed · Reason: Not in the first version/)
  assert.equal(view.buttons('Create work').length, 0)
  await view.unmount()
})

async function changeDecision(what: string): Promise<void> {
  await clickButton('Change')
  const [newWhat, why] = Array.from(document.body.getElementsByTagName('textarea') as ArrayLike<HTMLTextAreaElement>)
  await typeIn(newWhat, what)
  await typeIn(why, 'Clearer')
}

test('changing a decision of a finished work starts the work that applies it', async () => {
  const finished = { ...snapshot, works: [{ ...work, phase: 'done' as const }], questions: [], decisions: [decided] }
  const { api, calls } = fakeApi(finished)
  const view = await mount(api)
  await clickButton('Decisions and discards1')
  await changeDecision('Use our dialog')
  assert.match(view.text(), /This work is finished/)
  assert.equal(view.buttons('Save and continue').length, 1)
  await fire('aria-label', 'New decision', 'submit')
  assert.deepEqual(calls, [['replaceDecision', 'd1', { what: 'Use our dialog', why: 'Clearer' }]])

  const [objective] = Array.from(document.body.getElementsByTagName('textarea') as ArrayLike<HTMLTextAreaElement>)
  assert.match(objective.defaultValue, /Before: Keep the native dialog\n\nNow: Use our dialog\n\nWhy: Clearer/)
  await clickButton('Save')
  assert.deepEqual((calls.at(-1)?.[1] as unknown as { workspaceIds: string[] }).workspaceIds, ['legacy'])
  await view.unmount()
})

test('changing a decision of a finished task creates another task, and of an open one tells its session', async () => {
  const tasks = [{ ...task, stage: 'done' as const }, snapshot.tasks[1]]
  const { api, calls } = fakeApi({ ...snapshot, tasks, questions: [], decisions: [decided] })
  const view = await mount(api)
  await clickButton('Decisions and discards1')
  await changeDecision('Use our dialog')
  assert.match(view.text(), /CLI-1 is finished/)
  assert.equal(view.buttons('Save and continue').length, 1)
  await fire('aria-label', 'New decision', 'submit')
  assert.match(view.text(), /New task/)
  await fire('aria-label', 'New task', 'submit')
  const created = calls[1][1] as { title: string; workspaceId: string; criteria: string[] }
  assert.deepEqual([calls[1][0], created.title, created.workspaceId, created.criteria.length], ['createTask', 'Use our dialog', 'legacy', 2])
  await view.unmount()

  const open = await mount(fakeApi({ ...snapshot, decisions: [decided] }).api)
  await clickButton('Decisions and discards1')
  await clickButton('Change')
  assert.match(open.text(), /gets the change and applies it/)
  assert.equal(open.buttons('Save and continue').length, 0)
  await open.unmount()
})

test('starts from the defaults chosen in Settings', async () => {
  const { api, calls } = fakeApi(snapshot)
  const defaults = { defaultFlow: 'short', defaultProvider: 'codex', worktree: true } as const
  const view = await mount(api, { providers: ['claude', 'codex'], defaults, initialWorkId: 'w' })
  await clickButton('Open agent')
  assert.deepEqual(calls.at(-1), ['openSession', { workId: 'w', taskId: 'CLI-1', provider: 'codex', worktree: true }])
  await view.unmount()

  const list = await mount(api, { defaults })
  await clickButton('New work')
  const short = list.buttons('ShortImplement and test. For small changes.')[0]
  assert.equal(short.getAttribute('aria-pressed'), 'true')
  await list.unmount()

  // A default agent that is no longer enabled is ignored.
  const claudeOnly = await mount(api, { defaults, initialWorkId: 'w' })
  await clickButton('Open agent')
  assert.equal((calls.at(-1)?.[1] as { provider: string }).provider, 'claude')
  await claudeOnly.unmount()
})

test('lists finished works in a table that can be filtered, searched and opened', async () => {
  const discarded: Work = {
    ...work, id: 'x', key: 'PAY', title: 'Online payments', objective: 'Charge online', phase: 'discarded',
    discardReason: 'No budget',
  }
  const view = await mount(fakeApi({
    ...snapshot,
    works: [{ ...work, phase: 'done' }, discarded],
    tasks: [{ ...task, stage: 'done' }, { ...task, id: 'CLI-2', stage: 'discarded' }],
    questions: [],
    decisions: [decided],
  }).api)
  const rows = () => Array.from(document.body.getElementsByTagName('tr') as ArrayLike<Element>).slice(1)
    .map((row) => row.textContent)

  assert.match(view.text(), /FinishedAll 2Done 1Discarded 1/)
  assert.deepEqual(rows(), [
    'Customer signupSign customers upDone1 of 2 done1legacy',
    'Online paymentsCharge onlineDiscardedNo budget––legacy',
  ])

  await clickButton('Discarded 1')
  assert.equal(rows().length, 1)
  assert.match(rows()[0]!, /No budget/)
  await clickButton('All 2')

  const [search] = Array.from(document.body.getElementsByTagName('input') as ArrayLike<HTMLInputElement>)
  assert.equal(search.getAttribute('aria-label'), 'Search finished works')
  await typeIn(search, 'signup cli-2')
  assert.equal(rows().length, 1)
  await typeIn(search, 'nothing like this')
  assert.match(view.text(), /No finished works match\./)
  assert.match(view.text(), /All 2Done 1Discarded 1/)
  await fire('aria-label', 'Search finished works', 'keydown', { key: 'Escape' })
  assert.equal(rows().length, 2)

  await clickButton('Customer signup')
  assert.doesNotMatch(view.text(), /Search|All 2/)
  assert.match(view.text(), /Customer signup/)
  await view.unmount()
})
