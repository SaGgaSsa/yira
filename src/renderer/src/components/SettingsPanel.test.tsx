import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import React from 'react'
import { DEFAULT_USER_SETTINGS, type UserSettings } from '@shared/types'
import { initializeI18n } from '../i18n'
import { clickButton, flushReact, installTestDom, typeInput } from '../testing/testDom'
import type { SettingsSectionId } from './SettingsPanel'

const document = installTestDom()
await initializeI18n('en')

const saved: UserSettings[] = []
let saveFailure: Error | null = null
let saveGate: Promise<void> | null = null

Object.assign(globalThis, {
  electron: {
    settings: {
      save: async (settings: UserSettings) => {
        if (saveGate) await saveGate
        if (saveFailure) throw saveFailure
        saved.push(structuredClone(settings))
      },
    },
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
const { windowBufferRegistry } = await import('../utils/windowBufferRegistry')
const { SettingsPanel } = await import('./SettingsPanel')

let root: ReturnType<typeof ReactDOM.createRoot> | null = null

async function render(initialSection: SettingsSectionId): Promise<void> {
  root ??= ReactDOM.createRoot(document.body.appendChild(document.createElement('div')) as HTMLElement)
  root.render(<SettingsPanel initialSection={initialSection} onClose={() => undefined} onOpenJsonEditor={() => undefined} />)
  await flushReact()
}

async function unmount(): Promise<void> {
  root?.unmount()
  root = null
  await flushReact()
}

test.beforeEach(() => {
  saved.length = 0
  saveFailure = null
  saveGate = null
  useSettingsStore.setState({ ...DEFAULT_USER_SETTINGS, loaded: true })
})

test.afterEach(unmount)

test('closing the app saves the text still being typed', async () => {
  await render('browser')
  await typeInput('https://typed.example')
  assert.equal(saved.length, 0)

  await windowBufferRegistry.flush()
  assert.deepEqual(saved.map((settings) => settings.browser.homeUrl), ['https://typed.example'])
})

test('closing the app does not wait for the autosave delay', async () => {
  await render('shortcuts')
  useSettingsStore.setState({ shortcuts: { ...DEFAULT_USER_SETTINGS.shortcuts, newAgentSession: 'Alt+K' } })
  await flushReact()
  await clickButton('Reset all')
  assert.equal(saved.length, 0)

  await windowBufferRegistry.flush()
  assert.equal(saved.at(-1)?.shortcuts.newAgentSession, DEFAULT_USER_SETTINGS.shortcuts.newAgentSession)
})

test('closing the app waits for the save in flight and for what changed meanwhile', async () => {
  let release!: () => void
  saveGate = new Promise((resolve) => { release = resolve })
  await render('browser')
  await typeInput('https://first.example')
  const first = windowBufferRegistry.flush()
  await flushReact()
  await typeInput('https://second.example')
  let finished = false
  const second = windowBufferRegistry.flush().then(() => { finished = true })
  await flushReact()
  assert.equal(finished, false)

  release()
  await Promise.all([first, second])
  assert.deepEqual(saved.map((settings) => settings.browser.homeUrl), ['https://first.example', 'https://second.example'])
})

test('closing the app reports a failed save, and a retry saves it', async () => {
  await render('browser')
  await typeInput('https://retry.example')
  saveFailure = new Error('disk full')
  await assert.rejects(windowBufferRegistry.flush(), /disk full/)

  saveFailure = null
  await windowBufferRegistry.flush()
  assert.equal(saved.at(-1)?.browser.homeUrl, 'https://retry.example')
})

test('leaving Settings by any route saves the text still being typed', async () => {
  await render('browser')
  await typeInput('https://leaving.example')
  await unmount()
  assert.equal(saved.at(-1)?.browser.homeUrl, 'https://leaving.example')

  saved.length = 0
  await windowBufferRegistry.flush()
  assert.equal(saved.length, 0)
})

test('asking for another section keeps a change that is not saved yet', async () => {
  await render('browser')
  await typeInput('https://section.example')
  saveFailure = new Error('disk full')
  await assert.rejects(windowBufferRegistry.flush())
  saveFailure = null

  await render('appearance')
  await windowBufferRegistry.flush()
  assert.equal(saved.at(-1)?.browser.homeUrl, 'https://section.example')
})
