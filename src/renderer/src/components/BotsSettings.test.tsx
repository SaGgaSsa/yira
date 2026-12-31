import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import React from 'react'
import { normalizeBotInput, type BotDefinition, type BotDefinitionInput } from '@shared/bots'
import type { Routine } from '@shared/routines'
import { DEFAULT_USER_SETTINGS } from '@shared/types'
import { initializeI18n } from '../i18n'
import { clickButton, flushReact, installTestDom, pressKey, TestEvent, typeInput } from '../testing/testDom'

type AnyRecord = Record<PropertyKey, any>

const document = installTestDom()
// React selects the option of a `<select>` through this list.
Object.defineProperty(Object.getPrototypeOf(document.createElement('select')), 'options', {
  get(this: AnyRecord) { return this.getElementsByTagName('option') },
})
await initializeI18n('en')

function botFixture(id: string, name: string): BotDefinition {
  return {
    id, name, icon: 'sparkles', color: 'sky', provider: 'claude', model: '', description: '', role: '',
    workspaces: { mode: 'all' }, tools: [], callable: false, createdAt: 1, updatedAt: 1,
  } as unknown as BotDefinition
}

const REVIEWER_ID = 'bot-reviewer'
const WRITER_ID = 'bot-writer'

const routine = {
  id: 'r1', botId: REVIEWER_ID, workspaceId: 'w', name: 'Nightly', instruction: 'Check', schedule: { kind: 'manual' }, enabled: true,
} as unknown as Routine

let savedBots: BotDefinitionInput[] = []

Object.assign(globalThis, {
  electron: {
    bots: {
      list: async () => [botFixture(REVIEWER_ID, 'Reviewer'), botFixture(WRITER_ID, 'Writer')],
      onChanged: () => () => undefined,
      save: async (input: BotDefinitionInput) => {
        savedBots.push(input)
        return { ...botFixture(REVIEWER_ID, ''), ...normalizeBotInput(input), updatedAt: 2 }
      },
    },
    routines: { list: async () => [routine, { ...routine, id: 'r2', name: 'Weekly' }], onChanged: () => () => undefined },
    workspace: { list: async () => [{ id: 'w', name: 'web' }] },
    settings: { save: async () => undefined },
    terminal: { setAgentAlertsEnabled: async () => undefined },
    agents: { detect: async () => null },
    window: {
      getBackgroundMaterialState: async () => ({ supported: ['none'], active: 'none', requiresRestart: false }),
      setBackgroundMaterial: async () => ({ supported: ['none'], active: 'none', requiresRestart: false }),
    },
  },
})

// Vite turns `?raw` imports into text; Node cannot.
registerHooks({
  resolve: (specifier, context, next) => (
    specifier.endsWith('?raw') ? { url: 'data:text/javascript,export default ""', shortCircuit: true } : next(specifier, context)
  ),
})

const ReactDOM = await import('react-dom/client')
const { useSettingsStore } = await import('../store/settingsStore')
const { hasUnsavedChanges, leaveUnsavedChanges } = await import('../hooks/useUnsavedChanges')
const { AppDialogHost } = await import('./AppDialogHost')
const { SettingsPanel } = await import('./SettingsPanel')

const DIALOG = /Discard unsaved changes\?/
let root: ReturnType<typeof ReactDOM.createRoot>

const text = (): string => document.body.textContent ?? ''
const botName = (): string => (document.body.getElementsByTagName('input')[0] as AnyRecord).value

/** Clicks the first button whose text contains `label`; list rows also show the provider. */
async function clickRow(label: string): Promise<void> {
  const button = (Array.from(document.body.getElementsByTagName('button')) as AnyRecord[])
    .find((entry) => entry.textContent.includes(label))
  if (!button) throw new Error(`missing button with ${label}`)
  button.dispatchEvent(new TestEvent('click', { bubbles: true, button: 0 }))
  await flushReact()
}

test.beforeEach(async () => {
  savedBots = []
  useSettingsStore.setState({ ...DEFAULT_USER_SETTINGS, loaded: true })
  root = ReactDOM.createRoot(document.body.appendChild(document.createElement('div')) as HTMLElement)
  root.render(
    <>
      <SettingsPanel initialSection="bots" onClose={() => undefined} onOpenJsonEditor={() => undefined} />
      <AppDialogHost />
    </>,
  )
  await flushReact()
})

test.afterEach(async () => {
  root.unmount()
  await flushReact()
  assert.equal(hasUnsavedChanges(), false)
})

test('leaves an untouched bot without asking', async () => {
  let left = 0
  leaveUnsavedChanges(() => { left += 1 })
  assert.equal(left, 1)

  await clickRow('Writer')
  assert.doesNotMatch(text(), DIALOG)
  assert.equal(botName(), 'Writer')
})

test('asks before another bot replaces an edited one', async () => {
  await typeInput('Edited')
  await clickRow('Writer')
  assert.match(text(), DIALOG)
  await clickButton('Keep editing')
  assert.equal(botName(), 'Edited')

  await clickRow('Writer')
  await pressKey('Escape')
  assert.equal(botName(), 'Edited')

  await clickRow('Writer')
  await clickRow('Discard changes')
  // The first match is the button of the editor, which restores the stored bot.
  assert.equal(botName(), 'Reviewer')
})

test('asks before another section replaces an edited bot', async () => {
  await typeInput('Edited')
  await clickButton('Shortcuts')
  assert.match(text(), DIALOG)
  await pressKey('Enter')
  assert.doesNotMatch(text(), DIALOG)
  assert.match(text(), /Reset all/)
  assert.equal(hasUnsavedChanges(), false)
})

test('runs the way out only when the changes are discarded, and asks once', async () => {
  await typeInput('Edited')
  const calls: string[] = []
  const leave = (): void => leaveUnsavedChanges(() => leaveUnsavedChanges(() => { calls.push('leave') }))

  leaveUnsavedChanges(() => { calls.push('leave') }, () => { calls.push('stay') })
  await flushReact()
  await clickButton('Keep editing')
  assert.deepEqual(calls, ['stay'])

  leave()
  await flushReact()
  await pressKey('Enter')
  assert.deepEqual(calls, ['stay', 'leave'])
  assert.doesNotMatch(text(), DIALOG)
})

test('a saved bot no longer counts as edited, even when saving trims its name', async () => {
  await typeInput('Edited  ')
  assert.equal(hasUnsavedChanges(), true)
  const form = document.body.getElementsByTagName('form')[0] as AnyRecord
  form.dispatchEvent(new TestEvent('submit', { bubbles: true }))
  await flushReact()
  assert.equal(savedBots.length, 1)
  assert.equal(botName(), 'Edited')
  assert.equal(hasUnsavedChanges(), false)
})

test('an edited routine counts as unsaved until it is cancelled', async () => {
  await clickButton('Edit')
  assert.equal(hasUnsavedChanges(), false)
  const field = (Array.from(document.body.getElementsByTagName('input')) as AnyRecord[]).find((entry) => entry.value === 'Nightly')
  assert.ok(field)
  field.type = 'text'
  field.value = 'Hourly'
  field.dispatchEvent(new TestEvent('input', { bubbles: true }))
  await flushReact()
  assert.equal(hasUnsavedChanges(), true)

  await clickButton('Cancel')
  assert.equal(hasUnsavedChanges(), false)
})
