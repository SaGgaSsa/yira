import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import React from 'react'
import type { BotDefinition } from '@shared/bots'
import type { Environment } from '@shared/environments'
import { EMPTY_WORK_SNAPSHOT, WORK_LIMITS, type Work, type WorkReport, type WorkSnapshot, type WorkTask } from '@shared/work'
import { DEFAULT_USER_SETTINGS } from '@shared/types'
import type { WorkApi } from '@shared/workApi'
import { initializeI18n } from '../../i18n'
import { clickButton, flushReact, installTestDom, pressKey } from '../../testing/testDom'
import type { WorkRoute } from '../../utils/workRoute'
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

// React looks for the rest of a radio group after a click, and the test DOM has no selectors.
Object.assign(Object.getPrototypeOf(document), { querySelectorAll: () => [] })

await initializeI18n('en')

const ReactDOM = await import('react-dom/client')
const { AppDialogHost } = await import('../AppDialogHost')
const { WorkScreen } = await import('./WorkScreen')
const { WorkSettings } = await import('../settings/WorkSettings')
const { useSettingsStore } = await import('../../store/settingsStore')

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

function fakeApi(data: WorkSnapshot, failure?: string, results: Record<string, unknown> = {}) {
  const calls: unknown[][] = []
  const record = (name: string) => async (...args: unknown[]) => {
    calls.push([name, ...args])
    if (failure) throw new Error(failure)
    return results[name] ?? { workspaceId: 'legacy', tileId: 'tile-1', provider: 'claude' }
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

function RoutedScreen({ initialWorkId, ...props }: Omit<WorkScreenProps, 'route' | 'onRouteChange'> & { initialWorkId?: string }) {
  const [route, setRoute] = React.useState<WorkRoute>(
    initialWorkId ? { name: 'work', workId: initialWorkId } : { name: 'list' },
  )
  return <WorkScreen {...props} route={route} onRouteChange={setRoute} />
}

async function mount(api: WorkApi, props: Partial<React.ComponentProps<typeof RoutedScreen>> = {}) {
  const container = document.createElement('div') as HTMLElement
  document.body.appendChild(container as never)
  const root = ReactDOM.createRoot(container)
  root.render(
    <>
      <RoutedScreen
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

test('lists the stage columns without the questions, answered from the card of their task', async () => {
  const { api, calls } = fakeApi({ ...snapshot, questions: [{ ...snapshot.questions[0], context: 'Two rows share it.' }] })
  const view = await mount(api)

  assert.doesNotMatch(view.text(), /waiting for you|Repeated id\?|not delivered/)
  assert.match(view.text(), /Not applicable/)
  assert.match(view.text(), /Later: CLI-2, waits for CLI-1/)

  await clickButton('CLI-1legacyRulesWaits for 1 answer')
  assert.match(view.text(), /Repeated id\?Two rows share it\./)
  await clickButton('Reject(recommended)')
  assert.deepEqual(calls, [['answerQuestion', 'P1', 'Reject']])
  await view.unmount()
})

test('shows a failed action until it is closed', async () => {
  const view = await mount(fakeApi(snapshot, 'Question already answered').api, { initialWorkId: 'w' })
  await clickButton('Answer 1 question')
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

test('goes from a task in the stages to answer in Progress and back, without changing the chosen view', async () => {
  const { api } = fakeApi({ ...snapshot, questions: [{ ...snapshot.questions[0], context: 'Two rows share it.' }] })
  const view = await mount(api, { initialWorkId: 'w' })
  assert.doesNotMatch(view.text(), /Repeated id\?|Two rows share it\./)
  assert.equal(view.buttons('Answer 1 question').length, 1)

  await clickButton('Answer 1 question')
  assert.match(view.text(), /Unlocks/)
  assert.match(view.text(), /Repeated id\?Two rows share it\./)
  await view.unmount()

  // It was a jump: the next time the work opens in the view chosen before.
  const again = await mount(api, { initialWorkId: 'w' })
  assert.doesNotMatch(again.text(), /Unlocks/)
  await clickButton('Answer 1 question')
  await clickButton('Stages')
  assert.doesNotMatch(again.text(), /Unlocks/)
  assert.equal(again.buttons('Answer 1 question').length, 1)
  await again.unmount()
})

test('answers among the stages a question that belongs to no task', async () => {
  const { api, calls } = fakeApi({ ...snapshot, questions: [{ ...snapshot.questions[0], taskIds: [] }] })
  const view = await mount(api, { initialWorkId: 'w' })
  await clickButton('Warn')
  assert.deepEqual(calls, [['answerQuestion', 'P1', 'Warn']])
  await view.unmount()
})

const folds = () => document.body.getElementsByTagName('details').length

test('shows each stage without folding it, and folds only finished tasks', async () => {
  const defined: Work = { ...work, criteria: ['Nobody signs up twice'] }
  // The task of a short work repeats its definition.
  const only: WorkTask = { ...task, description: defined.objective, criteria: defined.criteria }
  const open = await mount(fakeApi({ ...snapshot, works: [defined], tasks: [only], questions: [] }).api, { initialWorkId: 'w' })
  assert.equal(folds(), 0)
  assert.equal(open.text().split(defined.objective).length, 2)
  assert.equal(open.text().split('Nobody signs up twice').length, 2)
  assert.match(open.text(), /ObjectiveSign customers upCriteriaNobody signs up twice/)
  assert.match(open.text(), /No evidence delivered yet\./)
  await open.unmount()

  const approved: Work = {
    ...defined, flow: 'full',
    design: { status: 'approved', summary: 'One endpoint', contract: 'POST /customers', tasks: [], missingWorkspaces: [] },
  }
  const done = await mount(fakeApi({
    ...snapshot, works: [approved], tasks: [{ ...only, stage: 'done' }], questions: [], decisions: [decided],
    notDone: [{ ...leftUndone, stage: 'implement', taskId: 'CLI-1' }],
  }).api, { initialWorkId: 'w' })
  assert.equal(folds(), 1)
  assert.match(done.text(), /SummaryOne endpointHow they connectPOST \/customers/)
  assert.match(done.text(), /DecisionsKeep the native dialogCLI-1/)
  assert.match(done.text(), /Not doneSearch by idCLI-1Reason: Not in the first versionResume when: Someone asks/)
  await done.unmount()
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

  assert.match(view.text(), /1 message not delivered/)
  await clickButton('See work')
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
  assert.deepEqual((calls[0][1] as { pending: string[] }).pending, ['n1'])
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

test('says how to try a task and what the user has to check', async () => {
  const delivered: WorkTask = {
    ...task, stage: 'test', howToTry: 'Run it and jump', evidence: [{ criterion: 'Feels fast', evidence: 'Jump twice', needsUser: true }],
  }
  const view = await mount(fakeApi({ ...snapshot, tasks: [delivered], questions: [] }).api, { initialWorkId: 'w' })
  assert.match(view.text(), /How to try itRun it and jumpCriteria and evidence/)
  assert.match(view.text(), /Feels fastFor you to check: Jump twice/)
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
  const second = { ...decidedLater, why: 'Fewer clicks', ifWrong: 'Medium', areas: ['ui' as const, 'ux' as const] }
  const { api, calls } = fakeApi({ ...snapshot, decisions: [decided, second] })
  const view = await mount(api)
  await clickButton('Decisions and discards2')
  assert.match(view.text(), /To review 2All decisions 2Pending 0/)
  assert.equal(view.text().match(/Area: /g)?.length, 1)
  assert.match(view.text(), /Area: ui, ux/)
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

const leftUndone = {
  id: 'n1', workId: 'w', stage: 'define' as const, what: 'Search by id', reason: 'Not in the first version',
  resumeWhen: 'Someone asks', author: 'user' as const, createdAt: '2026-12-31T10:00:00.000Z',
}
const undoneLater = { ...leftUndone, id: 'n2', what: 'Export', createdAt: '2026-12-31T09:00:00.000Z' }

/** Picks another choice in the list of the Pending tab; `current` is the text of its button. */
async function showEntries(current: string, next: string): Promise<void> {
  await clickButton(current)
  await clickOption(next)
}

const inputs = () => Array.from(document.body.getElementsByTagName('input') as ArrayLike<HTMLInputElement>)

/** The checkbox of a pending card, or of a row of the table of a new work. */
function checkbox(name: string): HTMLInputElement {
  const found = inputs().find((input) => input.getAttribute('aria-label') === name || input.getAttribute('id') === name)
  assert.ok(found, `missing checkbox ${name}`)
  return found
}

async function toggle(name: string): Promise<void> {
  const field = checkbox(name)
  Object.assign(field, { type: 'checkbox', checked: !field.checked })
  field.dispatchEvent(new Event('click', { bubbles: true }))
  await flushReact()
}

const searchField = (label: string) => inputs().find((input) => input.getAttribute('aria-label') === label)!

test('dismisses a pending entry and moves to the next one', async () => {
  const { api, calls } = fakeApi({ ...snapshot, notDone: [leftUndone, undoneLater] })
  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Pending 2')
  assert.match(view.text(), /Search by idReason: Not in the first versionResume when: Someone asksLeft outCustomer signuplegacy/)
  assert.equal(view.buttons('Create work').length, 0)
  assert.equal(view.buttons('Record decision').length, 0)

  await clickButton('Dismiss')
  assert.deepEqual(calls, [['dismissPending', 'n1']])
  assert.equal(card('n2').getAttribute('aria-current'), 'true')
  await fire('data-work-entry', 'n2', 'keydown', { key: 'ArrowUp' })
  assert.equal(card('n1').getAttribute('aria-current'), 'true')
  await view.unmount()
})

const replacedRule = {
  ...decided, id: 'b1', state: 'replaced' as const, replacedBy: 'c1', what: 'Save with a warning',
}
const changedRule = {
  ...decided, id: 'c1', what: 'Reject repeated ids', why: 'Data', author: 'user' as const, state: 'accepted' as const,
  createdAt: '2026-12-31T12:00:00.000Z', pendingAt: '2026-12-31T12:00:00.000Z',
}
const formWork: Work = { ...work, id: 'f', key: 'WEB', title: 'Customer form', workspaceIds: ['web'], flow: 'full', phase: 'design' }
const filtersLeft = { ...leftUndone, id: 'n3', workId: 'f', what: 'Keep filters' }
const pendingData: WorkSnapshot = {
  ...snapshot, questions: [], works: [work, formWork], decisions: [replacedRule, changedRule], notDone: [filtersLeft],
}

test('selects several pending entries, only counting the visible ones, and creates one work for them', async () => {
  const { api, calls } = fakeApi(pendingData)
  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Pending 2')
  assert.match(view.text(), /Reject repeated idsBefore: Save with a warningChangedCLI-1: Ruleslegacy/)
  assert.doesNotMatch(view.text(), /selected/)

  await toggle('Reject repeated ids')
  await toggle('Keep filters')
  assert.match(view.text(), /2 selectedin legacy and web/)
  await showEntries('All pending 2', 'Changed 1')
  assert.match(view.text(), /1 selectedin legacy/)
  await showEntries('Changed 1', 'All pending 2')
  assert.match(view.text(), /2 selected/)

  await clickButton('Create work')
  const [title] = inputs()
  assert.equal(title.value, '')
  assert.equal(textareas()[0].defaultValue, 'Do the pending items included in this work.')
  assert.ok(checkbox('work-pending-c1').checked && checkbox('work-pending-n3').checked)
  assert.match(view.text(), /Includes 2 pending\./)
  await typeIn(title, 'Follow-up')
  await clickButton('Save')
  const input = calls[0][1] as { pending: string[]; workspaceIds: string[] }
  assert.deepEqual(input.pending, ['c1', 'n3'])
  assert.deepEqual(input.workspaceIds, ['legacy', 'web'])
  await view.unmount()
})

test('creates a work for one selected change, or adds the selection to a work in progress', async () => {
  const { api, calls } = fakeApi(pendingData)
  const single = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Pending 2')
  await toggle('Reject repeated ids')
  await clickButton('Create work')
  assert.equal(inputs()[0].value, 'Reject repeated ids')
  assert.match(textareas()[0].defaultValue, /Before: Save with a warning\n\nNow: Reject repeated ids\n\nWhy: Data/)
  await single.unmount()

  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Pending 2')
  await toggle('Reject repeated ids')
  await clickButton('Clear')
  assert.doesNotMatch(view.text(), /selected/)
  // No work in progress has both workspaces.
  await toggle('Reject repeated ids')
  await toggle('Keep filters')
  assert.equal(view.buttons('Add to a work').length, 0)
  await toggle('Keep filters')
  await clickButton('Add to a work')
  await clickOption('Customer signup')
  assert.deepEqual(calls, [['includePending', 'w', ['c1']]])
  // It goes to the work.
  assert.equal(view.buttons('Add task').length, 1)
  await view.unmount()
})

test('lists what is in a work, done or dismissed, and searches it', async () => {
  const { api, calls } = fakeApi({
    ...pendingData,
    notDone: [filtersLeft, { ...leftUndone, dismissedAt: '2026-12-31T11:00:00.000Z' }],
    includes: [{ entryId: 'c1', workId: 'f' }, { entryId: 'n3', workId: 'f', doneAt: '2026-12-31T11:00:00.000Z' }],
  })
  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Pending 0')
  assert.match(view.text(), /Nothing pending\./)

  await showEntries('All pending 0', 'In a work 1')
  assert.match(view.text(), /In “Customer form”/)
  assert.equal(inputs().filter((input) => input.type === 'checkbox').length, 0)
  await clickButton('Take out')
  assert.deepEqual(calls.pop(), ['releasePending', 'c1'])

  await showEntries('In a work 1', 'Done 1')
  assert.match(view.text(), /Done in “Customer form”/)

  await showEntries('Done 1', 'Dismissed 1')
  assert.match(view.text(), /Search by id/)
  await typeIn(searchField('Search pending'), 'nothing like this')
  assert.match(view.text(), /No results\./)
  assert.match(view.text(), /Pending 0/)
  await fire('aria-label', 'Search pending', 'keydown', { key: 'Escape' })
  await clickButton('Restore')
  assert.deepEqual(calls, [['restorePending', 'n1']])
  await view.unmount()
})

test('searches the decisions and agrees only with the ones found', async () => {
  const third = { ...decidedLater, id: 'd4', what: 'Disable the link' }
  const { api, calls } = fakeApi({ ...snapshot, decisions: [decided, decidedLater, third] })
  const view = await mount(api)
  await clickButton('Decisions and discards3')
  await typeIn(searchField('Search decisions'), 'DISABLE')
  assert.doesNotMatch(view.text(), /native dialog/)
  assert.match(view.text(), /To review 3All decisions 3/)
  await clickButton('Agree with all')
  assert.deepEqual(calls, [['acceptDecision', 'd2'], ['acceptDecision', 'd4']])
  await view.unmount()
})

test('follows a restored card with the focus once it is pending again', async (t) => {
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
  const focused: string[] = []
  document.createElement = ((...args: Parameters<typeof createElement>) => {
    const element = createElement.apply(document, args)
    element.focus = () => {
      const id = element.getAttribute('data-work-entry')
      if (id) focused.push(id)
    }
    return element
  }) as typeof createElement
  t.after(() => { document.createElement = createElement })

  const view = await mount(live)
  await clickButton('Decisions and discards0')
  await clickButton('Pending 1')
  await showEntries('All pending 1', 'Dismissed 1')
  await clickButton('Restore')
  assert.deepEqual(focused, [])

  data = { ...data, notDone: [leftUndone, undoneLater] }
  changed()
  await flushReact()
  assert.deepEqual(focused, ['n2'])
  assert.equal(card('n2').getAttribute('aria-current'), 'true')
  assert.match(view.text(), /Pending 2/)
  assert.equal(view.buttons('All pending 2').length, 1)
  await view.unmount()
})

test('offers a new work the pending entries of its workspaces and keeps the marks', async () => {
  const { api, calls } = fakeApi({ ...pendingData, decisions: [replacedRule, changedRule, { ...decidedLater, id: 'r1' }] })
  const view = await mount(api)
  await clickButton('New work')
  assert.match(view.text(), /Choose the workspaces to see what is pending in them\./)

  await clickButton('Choose workspaces')
  await clickOption('legacy')
  assert.match(view.text(), /All 1Changed 1Left out 00 selected/)
  assert.match(view.text(), /Reject repeated idsBefore: Save with a warning/)
  assert.doesNotMatch(view.text(), /Keep filters|Disable the button/)
  await toggle('work-pending-c1')
  await clickOption('web')
  await toggle('work-pending-n3')
  assert.match(view.text(), /Includes 2 pending\./)

  // Out of the chosen workspaces it is not sent, but it stays marked.
  await fire('aria-label', 'Remove legacy', 'click')
  assert.match(view.text(), /Includes 1 pending\./)
  await clickOption('legacy')
  assert.match(view.text(), /Includes 2 pending\./)

  await typeIn(searchField('Search pending'), 'filters')
  assert.doesNotMatch(view.text(), /Reject repeated ids/)
  await typeIn(searchField('Search pending'), 'nothing like this')
  assert.match(view.text(), /No results\./)
  assert.match(view.text(), /Includes 2 pending\./)

  await typeIn(inputs()[0], 'Signup')
  await typeIn(textareas()[0], 'Sign up')
  await clickButton('Save')
  assert.deepEqual((calls[0][1] as { pending: string[] }).pending, ['c1', 'n3'])
  await view.unmount()
})

test('sends the whole list of pending entries when a work being defined is saved', async () => {
  const { api, calls } = fakeApi({
    ...pendingData,
    works: [{ ...work, phase: 'define' }, formWork],
    notDone: [leftUndone],
    includes: [{ entryId: 'n1', workId: 'w' }],
  })
  const view = await mount(api, { initialWorkId: 'w' })
  assert.ok(checkbox('work-pending-n1').checked)
  assert.equal(checkbox('work-pending-c1').checked, false)
  await toggle('work-pending-c1')
  await clickButton('Save')
  assert.equal(calls[0][0], 'updateWork')
  // The one it had goes first.
  assert.deepEqual((calls[0][2] as { pending: string[] }).pending, ['n1', 'c1'])
  await view.unmount()
})

/** The last one, which is the confirmation when a dialog is open. */
async function clickLast(label: string): Promise<void> {
  const button = Array.from(document.body.getElementsByTagName('button') as ArrayLike<Element>)
    .filter((candidate) => candidate.textContent === label).at(-1)
  assert.ok(button, `missing button ${label}`)
  button.dispatchEvent(new Event('click', { bubbles: true }))
  await flushReact()
}

test('asks which pending entries were done before finishing a work', async () => {
  const finished = { ...snapshot, questions: [], tasks: [{ ...task, stage: 'done' as const }] }
  const { api, calls } = fakeApi({
    ...finished,
    decisions: [replacedRule, changedRule],
    notDone: [leftUndone],
    includes: [{ entryId: 'c1', workId: 'w', reportedBy: 'CLI-1' }, { entryId: 'n1', workId: 'w' }],
  })
  const view = await mount(api, { initialWorkId: 'w' })
  assert.match(view.text(), /Reject repeated idsReported by CLI-1/)

  await clickButton('Mark as done')
  assert.match(view.text(), /Were these pending items done\?/)
  assert.match(view.text(), /Reject repeated idsCLI-1 reported it as done\.Search by idNo task reported it\./)
  await clickButton('Cancel')
  assert.doesNotMatch(view.text(), /Were these/)
  assert.deepEqual(calls, [])

  await clickButton('Mark as done')
  await clickButton('Mark as done')
  assert.deepEqual(calls, [['closeWork', 'w', ['c1']]])
  await view.unmount()

  // Without pending entries it only asks for confirmation.
  const plain = fakeApi(finished)
  const other = await mount(plain.api, { initialWorkId: 'w' })
  await clickButton('Mark as done')
  assert.doesNotMatch(other.text(), /Were these/)
  await clickLast('Mark as done')
  assert.deepEqual(plain.calls, [['closeWork', 'w']])
  await other.unmount()
})

test('names the work that has an entry instead of offering another one', async () => {
  const view = await mount(fakeApi({
    ...pendingData,
    notDone: [leftUndone],
    includes: [{ entryId: 'n1', workId: 'f' }],
  }).api, { initialWorkId: 'w' })
  assert.equal(view.buttons('Create work').length, 0)
  await clickButton('In “Customer form”')
  assert.match(view.text(), /Your approval/)
  await view.unmount()

  const done = await mount(fakeApi({
    ...pendingData,
    works: [{ ...work, phase: 'done' }, formWork],
    includes: [{ entryId: 'c1', workId: 'f', doneAt: '2026-12-31T11:00:00.000Z' }],
  }).api)
  await clickButton('Decisions and discards0')
  assert.equal(done.buttons('Done in “Customer form”').length, 1)
  assert.equal(done.buttons('Create work').length, 0)
  await done.unmount()
})

test('keeps a dismissed item in the history of its work, without offering a work for it', async () => {
  const view = await mount(fakeApi({
    ...snapshot, notDone: [{ ...leftUndone, dismissedAt: '2026-12-31T11:00:00.000Z' }],
  }).api, { initialWorkId: 'w' })
  assert.match(view.text(), /Search by idDismissedReason: Not in the first version/)
  assert.equal(view.buttons('Create work').length, 0)
  await view.unmount()
})

async function changeDecision(what: string): Promise<void> {
  await clickButton('Change')
  const [newWhat, why] = Array.from(document.body.getElementsByTagName('textarea') as ArrayLike<HTMLTextAreaElement>)
  await typeIn(newWhat, what)
  await typeIn(why, 'Clearer')
}

const applied = {
  ...decided, id: 'd9', what: 'Use our dialog', why: 'Clearer', author: 'user' as const, state: 'accepted' as const,
  createdAt: '2026-12-31T08:00:00.000Z', pendingAt: '2026-12-31T08:00:00.000Z',
}

test('changing a decision of a finished work starts the work that applies it', async () => {
  const finished = { ...snapshot, works: [{ ...work, phase: 'done' as const }], questions: [], decisions: [decided, applied] }
  const { api, calls } = fakeApi(finished, undefined, { replaceDecision: applied })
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
  const input = calls.at(-1)?.[1] as unknown as { workspaceIds: string[]; pending: string[] }
  assert.deepEqual([input.workspaceIds, input.pending], [['legacy'], ['d9']])
  await view.unmount()
})

test('changing a decision of a finished task creates another task, and of an open one tells its session', async () => {
  const tasks = [{ ...task, stage: 'done' as const }, snapshot.tasks[1]]
  const { api, calls } = fakeApi({ ...snapshot, tasks, questions: [], decisions: [decided] }, undefined, {
    replaceDecision: applied,
  })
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
  // The task takes the change up, so it is not pending anymore.
  assert.deepEqual(calls[2], ['includePending', 'w', ['d9']])
  await view.unmount()

  const open = await mount(fakeApi({ ...snapshot, decisions: [decided] }).api)
  await clickButton('Decisions and discards1')
  await clickButton('Change')
  assert.match(open.text(), /gets the change and applies it/)
  assert.equal(open.buttons('Save and continue').length, 0)
  await open.unmount()
})

test('a task for a change that is not pending takes nothing up', async () => {
  const { api, calls } = fakeApi({
    ...snapshot,
    questions: [],
    decisions: [{ ...replacedRule, taskId: undefined }, { ...changedRule, taskId: undefined, pendingAt: undefined }],
  })
  const view = await mount(api)
  await clickButton('Decisions and discards0')
  await clickButton('Create task')
  await fire('aria-label', 'New task', 'submit')
  assert.deepEqual(calls.map(([name]) => name), ['createTask'])
  await view.unmount()
})

test('changing a pending decision of a work in progress says that work gets it', async () => {
  const view = await mount(fakeApi({
    ...pendingData, works: [{ ...work, phase: 'done' }, formWork], includes: [{ entryId: 'c1', workId: 'f' }],
  }).api)
  await clickButton('Decisions and discards0')
  await fire('data-work-entry', 'c1', 'keydown', { key: 'c' })
  assert.match(view.text(), /The work “Customer form” includes it and gets the change\./)
  assert.equal(view.buttons('Save and continue').length, 0)
  await view.unmount()
})

test('starts from the defaults chosen in Settings', async () => {
  const { api, calls } = fakeApi(snapshot)
  const defaults = { defaultFlow: 'short', defaultProvider: 'codex', bots: {}, worktree: true } as const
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

const searchWork: Work = { ...work, id: 'e', key: 'SEA', title: 'Customer search', phase: 'done' }
const earlierRule = {
  ...decided, id: 'e1', workId: 'e', taskId: undefined, what: 'Show inactive customers', author: 'user' as const,
  state: 'accepted' as const,
}
const dismissedAccents = {
  ...leftUndone, id: 'n9', workId: 'e', what: 'Ignore accents', dismissedAt: '2026-12-31T11:00:00.000Z',
}
const against = { ...decided, link: { entryId: 'e1', relation: 'against' as const } }
const following = { ...decidedLater, link: { entryId: 'n9', relation: 'follows' as const } }
const linkedData: WorkSnapshot = {
  ...snapshot, questions: [], works: [work, searchWork], decisions: [against, following, earlierRule],
  notDone: [dismissedAccents],
}

const radios = () => inputs().filter((input) => input.type === 'radio')

async function choose(index: number): Promise<void> {
  const field = radios()[index]
  assert.ok(field, `missing radio ${index}`)
  Object.assign(field, { checked: true })
  field.dispatchEvent(new Event('click', { bubbles: true }))
  await flushReact()
}

test('shows the earlier entry and accepts with what was chosen for it', async () => {
  const { api, calls } = fakeApi(linkedData)
  const view = await mount(api)
  await clickButton('Decisions and discards2')

  assert.match(view.text(), /If wrong: LowGoes against an earlier decision of yoursShow inactive customersCustomer searchlegacy/)
  assert.match(view.text(), /Follows something you dismissedIgnore accentsCustomer searchlegacy/)
  assert.match(view.text(), /Both standThe new one is for this case only\./)
  assert.match(view.text(), /that goes to Pending\./)
  // Only the one that goes against a decision offers a choice.
  assert.deepEqual(radios().map((radio) => [radio.name, radio.checked]), [['earlier-d1', true], ['earlier-d1', false]])

  await clickButton('Agree')
  assert.deepEqual(calls.pop(), ['acceptDecision', 'd1'])

  await choose(1)
  // The arrows on a radio belong to it; the letters still act on the card.
  radios()[1].dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'ArrowDown' }))
  await flushReact()
  assert.equal(card('d1').getAttribute('aria-current'), 'true')
  radios()[1].dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'a' }))
  await flushReact()
  assert.deepEqual(calls.splice(0), [['acceptDecision', 'd1', true]])

  await fire('data-work-entry', 'd1', 'keydown', { key: 'ArrowDown' })
  await fire('data-work-entry', 'd2', 'keydown', { key: 'ArrowUp' })
  await fire('data-work-entry', 'd1', 'keydown', { key: 'a' })
  assert.deepEqual(calls, [['acceptDecision', 'd1', true]])

  await fire('data-work-entry', 'd1', 'click')
  await fire('data-work-entry', 'd1', 'keydown', { key: 'c' })
  assert.equal(radios().filter((radio) => radio.name === 'earlier-d1').length, 0)
  await view.unmount()
})

test('says what replacing the earlier decision does', async () => {
  const held = await mount(fakeApi({ ...linkedData, includes: [{ entryId: 'e1', workId: 'w' }] }).api)
  await clickButton('Decisions and discards2')
  assert.match(held.text(), /The work “Customer signup” gets the change\./)
  await held.unmount()

  const open = await mount(fakeApi({
    ...linkedData,
    works: [work, { ...searchWork, phase: 'tasks' }],
    tasks: [...linkedData.tasks, { ...task, id: 'SEA-1', workId: 'e' }],
    decisions: [against, { ...earlierRule, taskId: 'SEA-1' }],
  }).api)
  await clickButton('Decisions and discards1')
  assert.match(open.text(), /Its work is still in progress and gets the change\./)
  await open.unmount()
})

test('offers no choice for an earlier entry that is not a decision in force', async () => {
  const replaced = await mount(fakeApi({
    ...linkedData, decisions: [against, { ...earlierRule, author: 'agent', state: 'replaced' }],
  }).api)
  await clickButton('Decisions and discards1')
  assert.match(replaced.text(), /Goes against an earlier decisionAlready replaced/)
  assert.equal(radios().length, 0)
  await replaced.unmount()

  const left = await mount(fakeApi({
    ...linkedData,
    decisions: [{ ...against, link: { entryId: 'n9', relation: 'against' } }],
    notDone: [{ ...dismissedAccents, dismissedAt: undefined }],
  }).api)
  await clickButton('Decisions and discards1')
  assert.match(left.text(), /Goes against something left outIgnore accents/)
  assert.equal(radios().length, 0)
  await left.unmount()
})

test('does not agree in bulk with a decision that goes against something earlier', async () => {
  const plain = { ...decidedLater, id: 'd3', what: 'Disable the link' }
  const { api, calls } = fakeApi({ ...linkedData, decisions: [against, following, plain, earlierRule] })
  const view = await mount(api)
  await clickButton('Decisions and discards3')
  assert.equal(view.buttons('Agree with all').length, 0)
  await clickButton('Agree with 2')
  assert.deepEqual(calls, [['acceptDecision', 'd2'], ['acceptDecision', 'd3']])
  await view.unmount()

  const none = await mount(fakeApi({ ...linkedData, decisions: [against, { ...against, id: 'd5' }, earlierRule] }).api)
  await clickButton('Decisions and discards2')
  assert.equal(none.buttons('Agree with all').length + none.buttons('Agree with 0').length, 0)
  await none.unmount()
})

test('offers the same choice among the decisions of a work', async () => {
  const { api, calls } = fakeApi(linkedData)
  const view = await mount(api, { initialWorkId: 'w' })
  assert.match(view.text(), /Goes against an earlier decision of yoursShow inactive customers/)

  await choose(1)
  await clickButton('Agree')
  assert.deepEqual(calls, [['acceptDecision', 'd1', true]])

  await clickButton('Change')
  assert.equal(radios().filter((radio) => radio.name === 'earlier-d1').length, 0)
  assert.match(view.text(), /Goes against an earlier decision of yours/)
  await view.unmount()
})

const environment = (id: string, workspaceIds: string[]): Environment => ({
  id, name: id, workspaceIds, variablesFile: '', variablesMode: 'compose',
})
const clients = [environment('client-a', ['legacy']), environment('client-b', ['legacy']), environment('client-c', ['legacy', 'web'])]

function useEnvironments(t: TestContext, environments: Environment[] = clients, dbxEnabled = true): void {
  useSettingsStore.setState({ environments, dbx: { enabled: dbxEnabled } })
  t.after(() => { useSettingsStore.setState({ environments: [], dbx: { enabled: false } }) })
}

const testing: WorkTask = {
  ...task, stage: 'test',
  data: [
    { environmentId: 'client-a', found: true, detail: 'Invoice 20418' },
    { environmentId: 'client-b', found: false, detail: 'No invoice has both' },
  ],
}
const withEnvironments = (patch: Partial<WorkTask> = {}): WorkSnapshot => ({
  ...snapshot, questions: [], works: [{ ...work, environmentIds: ['client-a', 'client-b'] }], tasks: [{ ...testing, ...patch }],
})

const testSession = (tileId: string, environmentId: string, openedAt = '2027-01-01T10:00:00.000Z') => ({
  tileId, workspaceId: 'legacy', provider: 'claude' as const, workId: 'w', taskId: 'CLI-1', stage: 'test' as const,
  environmentId, openedAt,
})
const liveSession = (tileId: string, status: 'working' | 'done' = 'done') => ({
  sessionId: tileId, tileId, workspaceId: 'legacy', provider: 'claude' as const, status, startedAt: '', lastActivityAt: '',
})
const trial = (environmentId: string, outcome: 'passed' | 'failed' | 'not-tried', detail: string) => ({
  environmentId, environmentName: environmentId, outcome, detail, at: '2027-01-01T11:00:00.000Z',
})

const trialBox = (id: string) => checkbox(`work-trial-CLI-1-${id}`)
const marked = () => inputs().filter((input) => input.type === 'checkbox' && input.checked)
  .map((input) => input.getAttribute('id')?.replace('work-trial-CLI-1-', ''))

test('creates a work with the environments of its workspaces and drops the ones of a removed workspace', async (t) => {
  useEnvironments(t, [environment('client-a', ['legacy']), environment('client-w', ['web'])])
  const { api, calls } = fakeApi(snapshot)
  const view = await mount(api)
  await clickButton('New work')
  assert.doesNotMatch(view.text(), /Environments/)

  await clickButton('Choose workspaces')
  await clickOption('legacy')
  await clickButton('Choose environments')
  assert.ok(options().some((option) => option.textContent === 'client-a'))
  assert.ok(!options().some((option) => option.textContent?.startsWith('client-w')))
  await clickOption('client-a')

  await typeIn(inputs()[0], 'Signup')
  await typeIn(textareas()[0], 'Sign up')
  await clickButton('Save')
  assert.deepEqual((calls.at(-1)?.[1] as { environmentIds: string[] }).environmentIds, ['client-a'])
  await view.unmount()

  const other = fakeApi({ ...snapshot, works: [{ ...work, phase: 'define', environmentIds: ['client-a'] }] })
  const edit = await mount(other.api, { initialWorkId: 'w' })
  await fire('aria-label', 'Remove legacy', 'click')
  assert.doesNotMatch(edit.text(), /client-a/)
  await clickButton('Choose workspaces')
  await clickOption('web')
  await clickButton('Save')
  assert.deepEqual((other.calls.at(-1)?.[2] as { environmentIds: string[] }).environmentIds, [])
  await edit.unmount()
})

test('with DBX off does not offer environments for a work, and keeps the saved ones', async (t) => {
  useEnvironments(t, clients, false)
  const editing = fakeApi({ ...snapshot, works: [{ ...work, phase: 'define', environmentIds: ['client-a'] }] })
  const edit = await mount(editing.api, { initialWorkId: 'w' })
  assert.doesNotMatch(edit.text(), /Environments/)
  await clickButton('Save')
  assert.equal('environmentIds' in (editing.calls.at(-1)?.[2] as object), false)
  await edit.unmount()

  const progress = await mount(fakeApi(withEnvironments({ data: undefined })).api, { initialWorkId: 'w' })
  assert.doesNotMatch(progress.text(), /Sessions already open keep theirs\./)
  await progress.unmount()

  const design: Work = {
    ...work, flow: 'full', phase: 'design', environmentIds: ['client-a'],
    design: {
      status: 'submitted', summary: 'Summary', contract: '', missingWorkspaces: [],
      tasks: [{ number: 1, workspaceId: 'legacy', title: 'Rules', description: '', criteria: [], dependsOn: [] }],
    },
  }
  const review = await mount(fakeApi({ ...EMPTY_WORK_SNAPSHOT, works: [design] }).api, { initialWorkId: 'w' })
  assert.doesNotMatch(review.text(), /Not reported/)
  await review.unmount()
})

test('changes the environments of a work in progress', async (t) => {
  useEnvironments(t)
  const { api, calls } = fakeApi(withEnvironments())
  const view = await mount(api, { initialWorkId: 'w' })
  assert.match(view.text(), /Sessions already open keep theirs\./)
  await fire('aria-label', 'Remove client-a', 'click')
  assert.deepEqual(calls, [['updateWork', 'w', { environmentIds: ['client-b'] }]])
  await view.unmount()
})

test('shows what the design found in each environment of the work', async (t) => {
  useEnvironments(t)
  const design: Work = {
    ...work, flow: 'full', phase: 'design', environmentIds: ['client-a', 'client-b', 'client-c'],
    design: {
      status: 'submitted', summary: 'Summary', contract: '', missingWorkspaces: [],
      tasks: [{
        number: 1, workspaceId: 'legacy', title: 'Rules', description: '', criteria: [], dependsOn: [], data: testing.data,
      }],
    },
  }
  const view = await mount(fakeApi({ ...EMPTY_WORK_SNAPSHOT, works: [design] }).api, { initialWorkId: 'w' })
  assert.match(view.text(), /client-aHas data: Invoice 20418client-bNo data: No invoice has bothclient-cNot reported/)
  await view.unmount()
})

test('tests a task in the marked environments, without leaving the work', async (t) => {
  useEnvironments(t)
  const { api, calls } = fakeApi(withEnvironments())
  const opened: string[][] = []
  const view = await mount(api, { initialWorkId: 'w', onOpenSession: (...args) => opened.push(args) })
  // Only the one with data starts marked.
  assert.deepEqual(marked(), ['client-a'])
  assert.equal(view.buttons('Open agent').length, 0)
  assert.equal(view.buttons('Test without environment').length, 1)

  // One that the work did not choose.
  await toggle('work-trial-CLI-1-client-c')
  await clickButton('Test in 2 environments')
  const input = { workId: 'w', taskId: 'CLI-1', provider: 'claude' }
  assert.deepEqual(calls, [
    ['openSession', { ...input, environmentId: 'client-a' }],
    ['openSession', { ...input, environmentId: 'client-c' }],
  ])
  assert.deepEqual(opened, [])
  assert.match(view.text(), /Mark at least one environment\./)
  assert.ok(view.buttons('Test in 0 environments')[0].hasAttribute('disabled'))

  await clickButton('Test without environment')
  assert.deepEqual(calls.at(-1), ['openSession', input])
  assert.deepEqual(opened, [['legacy', 'tile-1']])
  // With a single one it goes to its session.
  await toggle('work-trial-CLI-1-client-b')
  await clickButton('Test in 1 environment')
  assert.deepEqual(calls.at(-1), ['openSession', { ...input, environmentId: 'client-b' }])
  assert.equal(opened.length, 2)
  await view.unmount()
})

test('keeps opening the other environments when one fails, and shows the error in its row', async (t) => {
  useEnvironments(t)
  const { api } = fakeApi(withEnvironments())
  const requested: Array<string | undefined> = []
  api.openSession = async ({ environmentId }) => {
    requested.push(environmentId)
    if (environmentId === 'client-a') throw new Error('The variables file is not there')
    return { workspaceId: 'legacy', tileId: 'tile-2', provider: 'claude' }
  }
  const view = await mount(api, { initialWorkId: 'w' })
  await toggle('work-trial-CLI-1-client-b')
  await clickButton('Test in 2 environments')
  assert.deepEqual(requested, ['client-a', 'client-b'])
  assert.match(view.text(), /Invoice 20418The variables file is not there/)
  // The failed one stays marked to try again.
  assert.deepEqual(marked(), ['client-a'])
  await view.unmount()
})

test('shows results and running sessions, and sends a failed task back without a note', async (t) => {
  useEnvironments(t)
  const data = withEnvironments({
    trials: [trial('client-a', 'failed', 'Total is wrong'), { ...trial('gone', 'passed', 'Fine'), environmentName: 'old-client' }],
  })
  const { api, calls } = fakeApi({
    ...data, sessions: [testSession('t-a', 'client-a'), testSession('t-b', 'client-b'), testSession('t-c', 'client-c')],
  })
  const opened: string[][] = []
  const view = await mount(api, {
    initialWorkId: 'w',
    sessions: [liveSession('t-a'), liveSession('t-b', 'working'), liveSession('t-c')],
    onOpenSession: (...args) => opened.push(args),
  })

  assert.match(view.text(), /client-aFailedTotal is wrong/)
  assert.match(view.text(), /client-bSession in progress/)
  assert.match(view.text(), /old-clientPassedFine/)
  assert.match(view.text(), /2 test sessions are still in progress\./)
  // The latest session is not working, but another one is.
  assert.match(view.text(), /Agent working/)
  assert.equal(view.buttons('Go to session').length, 3)
  await fire('aria-label', 'Go to session: client-b', 'click')
  assert.deepEqual(opened, [['legacy', 't-b']])
  // Nothing with data is left to test, and the ones of the work have a result or a session.
  assert.deepEqual(marked(), [])
  await toggle('work-trial-CLI-1-client-a')
  assert.ok(trialBox('client-a').checked)
  assert.ok(!inputs().some((input) => input.getAttribute('id') === 'work-trial-CLI-1-gone'))

  await clickButton('Implement again')
  assert.doesNotMatch(document.body.textContent, /What failed\?/)
  assert.match(view.text(), /Note \(optional\)/)
  await clickButton('Send back')
  assert.deepEqual(calls, [['recordTaskResult', 'CLI-1', { passed: false, note: '' }]])
  await view.unmount()
})

test('marks the environments of the work when none has data, and lists the results of past rounds', async (t) => {
  useEnvironments(t)
  const view = await mount(fakeApi(withEnvironments({
    data: undefined,
    rounds: [{ stage: 'test', passed: false, note: '', at: '2027-01-01T09:00:00.000Z', trials: [trial('client-a', 'failed', 'Crash')] }],
  })).api, { initialWorkId: 'w' })
  assert.deepEqual(marked(), ['client-a', 'client-b'])
  assert.match(view.text(), /Failed in Test\.client-a: Failed\. Crash/)
  await view.unmount()
})

test('keeps the test of a task as it was when its workspace has no environment', async (t) => {
  useEnvironments(t, [environment('client-w', ['web'])])
  const { api, calls } = fakeApi(withEnvironments({ data: undefined }))
  const view = await mount(api, { initialWorkId: 'w' })
  assert.doesNotMatch(view.text(), /Environments to test in/)
  await clickButton('Open agent')
  assert.deepEqual(calls, [['openSession', { workId: 'w', taskId: 'CLI-1', provider: 'claude' }]])
  await view.unmount()
})

const DATA_URL = 'data:image/png;base64,cHJldmlldw=='

Object.defineProperty(globalThis, 'FileReader', {
  configurable: true,
  value: class {
    result = DATA_URL
    onload: (() => void) | null = null
    readAsDataURL(): void {
      this.onload?.()
    }
  },
})

/** Every pasted image is saved under the next path. */
function useImageSaves(t: TestContext): void {
  let saved = 0
  Object.assign(globalThis, {
    electron: { agents: { savePromptImage: async () => ({ path: `tmp/image-${++saved}.png` }) } },
  })
  t.after(() => { Reflect.deleteProperty(globalThis, 'electron') })
}

const field = (tag: 'input' | 'textarea', index = 0) => document.body.getElementsByTagName(tag)[index] as HTMLTextAreaElement
const images = () => Array.from(document.body.getElementsByTagName('img') as ArrayLike<Element>)
const dialogs = () => Array.from(document.body.getElementsByTagName('div') as ArrayLike<Element>)
  .filter((element) => element.getAttribute('role') === 'dialog')

async function pasteImage(): Promise<void> {
  const file = { type: 'image/png', size: 3, arrayBuffer: async () => new ArrayBuffer(3) }
  field('textarea').dispatchEvent(Object.assign(new Event('paste', { bubbles: true }), {
    clipboardData: { items: [{ kind: 'file', type: file.type, getAsFile: () => file }], files: [] },
  }))
  await flushReact()
}

async function fillNewWork(objective: string): Promise<void> {
  await clickButton('New work')
  await typeIn(field('input'), 'Signup')
  await typeIn(field('textarea'), objective)
  await clickButton('Choose workspaces')
  await clickOption('legacy')
}

const sent = (calls: unknown[][], name: string) => (
  calls.find(([call]) => call === name)!.at(-1) as Record<string, unknown>
)

test('sends the images pasted in the objective of a new work', async (t) => {
  useImageSaves(t)
  const { api, calls } = fakeApi(snapshot, undefined, { createWork: work })
  const view = await mount(api)
  await fillNewWork('Match this')
  await pasteImage()
  await pasteImage()

  assert.equal(field('textarea').value, 'Match this [Image #1] [Image #2] ')
  assert.equal(images().length, 2)
  await fire('aria-label', 'Remove image 1', 'click')
  assert.equal(field('textarea').value, 'Match this [Image #2]')
  assert.equal(images().length, 1)

  await clickButton('Save')
  const input = sent(calls, 'createWork')
  assert.equal(input.objective, 'Match this [Image #2]')
  assert.deepEqual(input.images, [{ number: 2, path: 'tmp/image-2.png' }])
  await view.unmount()
})

test('does not send images when none was attached, or when its citation does not fit', async (t) => {
  useImageSaves(t)
  const { api, calls } = fakeApi(snapshot, undefined, { createWork: work })
  const view = await mount(api)
  const full = 'a'.repeat(WORK_LIMITS.text - 2)
  await fillNewWork(full)
  await pasteImage()

  assert.equal(field('textarea').value, full)
  assert.equal(images().length, 0)
  assert.match(view.text(), /Could not attach image\./)
  await clickButton('Save')
  assert.equal('images' in sent(calls, 'createWork'), false)
  await view.unmount()
})

test('cannot save while an image is being saved', async (t) => {
  Object.assign(globalThis, { electron: { agents: { savePromptImage: () => new Promise(() => undefined) } } })
  t.after(() => { Reflect.deleteProperty(globalThis, 'electron') })
  const view = await mount(fakeApi(snapshot).api)
  await fillNewWork('Match this')
  assert.equal(view.buttons('Save')[0].hasAttribute('disabled'), false)
  await pasteImage()

  assert.equal(view.buttons('Save')[0].hasAttribute('disabled'), true)
  assert.equal(view.buttons('Start')[0].hasAttribute('disabled'), true)
  await view.unmount()
})

const withImage: Work = {
  ...work,
  phase: 'define',
  objective: 'Like [Image #2], not [Image #4]',
  images: [{ number: 2, path: 'work/image-2.png' }],
}

test('keeps the images of a work being defined and numbers the next one after them', async (t) => {
  useImageSaves(t)
  const { api, calls } = fakeApi({ ...EMPTY_WORK_SNAPSHOT, works: [withImage] }, undefined, { readImage: DATA_URL })
  const view = await mount(api, { initialWorkId: 'w' })
  assert.deepEqual(images().map((image) => image.getAttribute('src')), [DATA_URL])
  await pasteImage()
  assert.match(field('textarea').value, /\[Image #4\] \[Image #5\] $/)

  await clickButton('Save')
  assert.deepEqual(sent(calls, 'updateWork').images, [
    { number: 2, path: 'work/image-2.png' },
    { number: 5, path: 'tmp/image-1.png' },
  ])
  await view.unmount()
})

test('removes the last image of a work, also when it has no preview', async () => {
  const { api, calls } = fakeApi({ ...EMPTY_WORK_SNAPSHOT, works: [withImage] })
  Object.assign(api, { readImage: async () => { throw new Error('missing file') } })
  const view = await mount(api, { initialWorkId: 'w' })
  assert.equal(images().length, 0)

  await fire('aria-label', 'Remove image 2', 'click')
  await clickButton('Save')
  const patch = sent(calls, 'updateWork')
  assert.deepEqual(patch.images, [])
  assert.equal(patch.objective, 'Like , not [Image #4]')
  await view.unmount()
})

test('reads the images of a work and opens one large', async () => {
  const { api, calls } = fakeApi(
    { ...EMPTY_WORK_SNAPSHOT, works: [{ ...withImage, phase: 'tasks' }] },
    undefined,
    { readImage: DATA_URL },
  )
  const view = await mount(api, { initialWorkId: 'w' })
  assert.deepEqual(calls, [['readImage', 'w', 2]])

  await fire('aria-label', 'Open image 2', 'click')
  assert.equal(dialogs().length, 1)
  await pressKey('Escape')
  assert.equal(dialogs().length, 0)
  await fire('aria-label', 'Open image 2', 'click')
  await fire('aria-label', 'Close image', 'click')
  assert.equal(dialogs().length, 0)
  await view.unmount()
})

test('shows the images of the objective while reviewing the design', async () => {
  const { api } = fakeApi(
    { ...EMPTY_WORK_SNAPSHOT, works: [{ ...withImage, flow: 'full', phase: 'design' }] },
    undefined,
    { readImage: DATA_URL },
  )
  const view = await mount(api, { initialWorkId: 'w' })
  assert.deepEqual(images().map((image) => image.getAttribute('alt')), ['Attached image 2'])
  await view.unmount()
})

const bot = (id: string, name: string, patch: Partial<BotDefinition> = {}): BotDefinition => ({
  id: `bot-${id}`, name, icon: 'wrench', color: 'sky', provider: 'claude', model: '', description: '', role: '',
  workspaces: { mode: 'all' }, tools: [], callable: false, createdAt: '', updatedAt: '', ...patch,
})
const builder = bot('builder', 'Builder')
const tester = bot('tester', 'Tester')

const withBots = (bots: Work['bots'], tasks: WorkTask[] = [task]): WorkSnapshot => ({
  ...snapshot, questions: [], works: [{ ...work, bots }], tasks,
})

test('opens a task with the bot of its stage, or with the one chosen instead', async () => {
  const { api, calls } = fakeApi(withBots({ implement: { botId: 'bot-builder' } }))
  const view = await mount(api, { initialWorkId: 'w', bots: [builder, tester] })
  await clickButton('Open agent')
  assert.deepEqual(calls.at(-1), ['openSession', { workId: 'w', taskId: 'CLI-1', botId: 'bot-builder' }])

  await fire('aria-label', 'Who does it: Builder', 'click')
  await clickOption('Claude')
  await clickButton('Open agent')
  assert.deepEqual(calls.at(-1), ['openSession', { workId: 'w', taskId: 'CLI-1', provider: 'claude' }])
  await view.unmount()
})

test('uses the choice for the workspace of the task over the bot of the stage', async () => {
  const java = fakeApi(withBots({ implement: { botId: 'bot-builder', workspaces: { legacy: 'bot-tester' } } }))
  const view = await mount(java.api, { initialWorkId: 'w', bots: [builder, tester] })
  await clickButton('Open agent')
  assert.equal((java.calls.at(-1)?.[1] as { botId: string }).botId, 'bot-tester')
  await view.unmount()

  const plain = fakeApi(withBots({ implement: { botId: 'bot-builder', workspaces: { legacy: null } } }))
  const regular = await mount(plain.api, { initialWorkId: 'w', bots: [builder, tester] })
  await clickButton('Open agent')
  assert.deepEqual(plain.calls.at(-1), ['openSession', { workId: 'w', taskId: 'CLI-1', provider: 'claude' }])
  await regular.unmount()
})

test('does not open a session while the bot of the stage is not available', async () => {
  const elsewhere = { ...builder, workspaces: { mode: 'selected' as const, workspaceIds: ['web'] } }
  for (const bots of [[], [elsewhere]]) {
    const { api, calls } = fakeApi(withBots({ implement: { botId: 'bot-builder' } }))
    const view = await mount(api, { initialWorkId: 'w', bots })
    assert.match(view.text(), /The bot of this stage is not available\. Choose who does it\./)
    assert.ok(view.buttons('Open agent')[0].hasAttribute('disabled'))

    await fire('aria-label', 'Who does it: Choose who does it', 'click')
    await clickOption('Claude')
    assert.doesNotMatch(view.text(), /not available/)
    await clickButton('Open agent')
    assert.deepEqual(calls, [['openSession', { workId: 'w', taskId: 'CLI-1', provider: 'claude' }]])
    await view.unmount()
  }
})

test('starts a new work with the bots of Settings, marks what changes and sends them', async () => {
  const { api, calls } = fakeApi(snapshot)
  const defaults = { ...DEFAULT_USER_SETTINGS.work, bots: { implement: { botId: 'bot-builder' } } }
  const view = await mount(api, { bots: [builder, tester], defaults })
  await fillNewWork('Sign up')
  // With one workspace there is nothing to tell apart.
  assert.equal(view.buttons('Another bot in a workspace').length, 0)
  await clickOption('web')
  await clickButton('Choose workspaces')
  assert.doesNotMatch(view.text(), /Changed for this work\./)

  await fire('aria-label', 'Implement: Builder', 'click')
  await clickOption('No bot')
  assert.match(view.text(), /Changed for this work\./)
  await clickButton('Use the one from Settings')
  assert.doesNotMatch(view.text(), /Changed for this work\./)

  await fire('aria-label', 'Test: Another bot in a workspace', 'click')
  await clickOption('legacy')
  assert.match(view.text(), /Changed for this work\./)
  await fire('aria-label', 'Test in legacy: No bot', 'click')
  await clickOption('TesterClaude')
  await clickButton('Save')
  assert.deepEqual(sent(calls, 'createWork').bots, {
    implement: { botId: 'bot-builder' },
    test: { workspaces: { legacy: 'bot-tester' } },
  })
  await view.unmount()
})

test('changes the bots of a work from its column', async () => {
  const { api, calls } = fakeApi(withBots({ implement: { botId: 'bot-builder' } }))
  const view = await mount(api, { initialWorkId: 'w', bots: [builder, tester] })
  assert.match(view.text(), /Who does each stageChangeImplementBuilderTestNo bot/)

  await clickButton('Change')
  await fire('aria-label', 'Test: No bot', 'click')
  await clickOption('TesterClaude')
  assert.deepEqual(calls, [['updateWork', 'w', {
    bots: { implement: { botId: 'bot-builder' }, test: { botId: 'bot-tester' } },
  }]])
  await clickButton('Close')
  assert.match(view.text(), /ImplementBuilder/)
  await view.unmount()

  const none = await mount(fakeApi(snapshot).api, { initialWorkId: 'w' })
  assert.doesNotMatch(none.text(), /Who does each stage/)
  await none.unmount()
})

const report = (results: WorkReport['results']): WorkReport => ({
  summary: 'Tried 4 invoices.', results, provider: 'claude', botId: 'bot-tester', botName: 'Old tester',
  at: '2027-01-01T11:00:00.000Z',
})

test('shows what a check reported and whether it waits for the user', async () => {
  const passed = report([
    { outcome: 'passed', subject: 'Both discounts', detail: 'Line 88' },
    { outcome: 'note', subject: 'Rounding twice', detail: 'Already like that' },
  ])
  const clean = await mount(fakeApi(withBots(undefined, [{ ...task, stage: 'test', report: passed }])).api, {
    initialWorkId: 'w', bots: [tester],
  })
  assert.match(clean.text(), /TesterClaudeTried 4 invoices\.PassesBoth discountsLine 88NoteRounding twice/)
  assert.match(clean.text(), /Nothing blocking\. It waits for you\./)
  await clean.unmount()

  const untried = report([{ outcome: 'not-tried', subject: 'Printing', detail: 'No printer' }])
  const unsure = await mount(fakeApi(withBots(undefined, [{ ...task, stage: 'test', report: untried }])).api, {
    initialWorkId: 'w',
  })
  // The bot was deleted: the name it had then is shown.
  assert.match(unsure.text(), /Old testerClaude/)
  assert.match(unsure.text(), /Something could not be tested\. It waits for you\./)
  await unsure.unmount()
})

test('shows the failed report of the last round to a task that went back', async () => {
  const failed = report([{ outcome: 'failed', subject: 'No discounts', detail: 'Shows an empty line' }])
  const rounds = [{ stage: 'test' as const, passed: false, note: '', at: failed.at, report: failed }]
  const back = await mount(fakeApi(withBots(undefined, [{ ...task, rounds, failedRounds: 1 }])).api, {
    initialWorkId: 'w', bots: [tester],
  })
  assert.match(back.text(), /It went back to implement on its own\./)
  assert.match(back.text(), /FailsNo discountsShows an empty line/)
  // Also listed with the checks of the task.
  assert.match(back.text(), /No discounts: Fails\. Shows an empty line/)
  await back.unmount()

  const stopped = await mount(fakeApi(withBots(undefined, [{ ...task, rounds, failedRounds: 2 }])).api, {
    initialWorkId: 'w',
  })
  assert.match(stopped.text(), /It stopped here and waits for your decision\./)
  await stopped.unmount()
})

test('offers a new session once the one of a check has reported', async () => {
  const opened = {
    tileId: 't', workspaceId: 'legacy', provider: 'claude' as const, workId: 'w', taskId: 'CLI-1',
    stage: 'test' as const, openedAt: '2027-01-01T10:00:00.000Z',
  }
  const running = { ...withBots(undefined, [{ ...task, stage: 'test' }]), sessions: [opened] }
  const view = await mount(fakeApi(running).api, { initialWorkId: 'w', sessions: [liveSession('t')] })
  assert.equal(view.buttons('Open agent').length, 0)
  await view.unmount()

  const over = { ...running, tasks: [{ ...task, stage: 'test' as const, report: report([]) }] }
  const next = await mount(fakeApi(over).api, { initialWorkId: 'w', sessions: [liveSession('t')] })
  assert.equal(next.buttons('Open agent').length, 1)
  assert.equal(next.buttons('Go to session').length, 1)
  await next.unmount()
})

async function mountSettings(t: TestContext, bots: BotDefinition[], patches: unknown[]) {
  Object.assign(globalThis, {
    electron: {
      bots: { list: async () => bots, onChanged: () => () => undefined },
      workspace: { list: async () => workspaces },
    },
  })
  const container = document.createElement('div') as HTMLElement
  document.body.appendChild(container as never)
  const root = ReactDOM.createRoot(container)
  root.render(
    <WorkSettings
      value={{ ...DEFAULT_USER_SETTINGS.work, enabled: true }}
      enabledProviders={['claude']}
      onChange={(patch) => patches.push(patch)}
    />,
  )
  t.after(async () => {
    root.unmount()
    container.parentNode?.removeChild(container)
    Reflect.deleteProperty(globalThis, 'electron')
    await flushReact()
  })
  await flushReact()
  return () => container.textContent ?? ''
}

test('chooses the bot of each stage in Settings', async (t) => {
  const patches: unknown[] = []
  const text = await mountSettings(t, [tester], patches)
  assert.match(text(), /Who does each stage/)
  await fire('aria-label', 'Test: No bot', 'click')
  await clickOption('TesterClaude')
  assert.deepEqual(patches, [{ bots: { test: { botId: 'bot-tester' } } }])
})

test('says in Settings where bots are created when there is none', async (t) => {
  const text = await mountSettings(t, [], [])
  assert.match(text(), /Bots are created in Settings > Bots\./)
  assert.doesNotMatch(text(), /Without a bot/)
})
