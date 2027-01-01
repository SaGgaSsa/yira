import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import React from 'react'
import type { DbxConnectionsResult, Environment } from '@shared/environments'
import { DEFAULT_USER_SETTINGS, type UserSettings } from '@shared/types'
import { initializeI18n } from '../../i18n'
import { clickButton, flushReact, installTestDom, TestEvent } from '../../testing/testDom'

const document = installTestDom()
Object.getPrototypeOf(document.createElement('div')).constructor.prototype.getBoundingClientRect = () => (
  { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }
)
await initializeI18n('en')

const saved: UserSettings[] = []
const connections: DbxConnectionsResult = {
  status: 'ok',
  connections: [{ id: 'db-a', name: 'client-a-local', type: 'postgres' }],
}
let connectionsResult: DbxConnectionsResult = connections
let missing: string[] = []

Object.assign(globalThis, {
  electron: {
    settings: { save: async (settings: UserSettings) => { saved.push(structuredClone(settings)) } },
    terminal: { setAgentAlertsEnabled: async () => undefined },
    agents: { detect: async () => null },
    window: {
      getBackgroundMaterialState: async () => ({ supported: ['none'], active: 'none', requiresRestart: false }),
      setBackgroundMaterial: async () => ({ supported: ['none'], active: 'none', requiresRestart: false }),
    },
    workspace: { list: async () => [{ id: 'server', name: 'server' }] },
    environments: {
      listConnections: async () => connectionsResult,
      missingFiles: async (paths: string[]) => paths.filter((path) => missing.includes(path)),
      chooseFile: async () => 'D:\\env\\client-a.env',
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
const { useSettingsStore } = await import('../../store/settingsStore')
const { windowBufferRegistry } = await import('../../utils/windowBufferRegistry')
const { AppDialogHost } = await import('../AppDialogHost')
const { SettingsPanel } = await import('../SettingsPanel')

const clientA: Environment = {
  id: 'env-a',
  name: 'client-a',
  connectionId: 'db-a',
  connectionName: 'client-a-local',
  workspaceIds: ['server'],
  variablesFile: 'D:\\env\\client-a.env',
  variablesMode: 'compose',
}

let root: ReturnType<typeof ReactDOM.createRoot> | null = null
let container: any = null

async function render(environments: Environment[]): Promise<void> {
  useSettingsStore.setState({ ...DEFAULT_USER_SETTINGS, environments, loaded: true })
  container = document.body.appendChild(document.createElement('div'))
  root = ReactDOM.createRoot(container)
  root.render(
    <>
      <SettingsPanel initialSection="environments" onClose={() => undefined} onOpenJsonEditor={() => undefined} />
      <AppDialogHost />
    </>,
  )
  await flushReact()
}

function elements(tagName: string): any[] {
  return Array.from(document.body.getElementsByTagName(tagName))
}

function text(): string {
  return document.body.textContent ?? ''
}

/** The field the label with this text points to. */
function field(label: string): any {
  const id = elements('label').find((entry) => entry.textContent === label)?.getAttribute('for')
  const input = elements('input').find((entry) => entry.getAttribute('id') === id)
  if (!input) throw new Error(`missing field ${label}`)
  return input
}

async function fill(label: string, value: string): Promise<void> {
  const input = field(label)
  input.type = 'text'
  input.value = value
  input.dispatchEvent(new TestEvent('input', { bubbles: true }))
  await flushReact()
}

async function click(element: any): Promise<void> {
  element.dispatchEvent(new TestEvent('click', { bubbles: true, button: 0 }))
  await flushReact()
}

async function choose(menu: string, option: string): Promise<void> {
  await click(elements('button').find((entry) => entry.getAttribute('aria-label')?.startsWith(`${menu}:`)))
  await click(elements('div').find((entry) => entry.getAttribute('role') === 'option' && entry.textContent === option))
}

async function submit(): Promise<void> {
  elements('form')[0].dispatchEvent(new TestEvent('submit', { bubbles: true }))
  await flushReact()
}

async function savedEnvironments(): Promise<Environment[] | undefined> {
  await windowBufferRegistry.flush()
  return saved.at(-1)?.environments
}

test.beforeEach(() => {
  saved.length = 0
  connectionsResult = connections
  missing = []
})

test.afterEach(async () => {
  root?.unmount()
  root = null
  container?.parentNode?.removeChild(container)
  await flushReact()
})

test('adds an environment', async () => {
  await render([])
  await clickButton('Add environment')
  await fill('Name', ' client-a ')
  await choose('DBX connection', 'client-a-local')
  await choose('Workspaces where you can choose it', 'server')
  await clickButton('Browse')
  assert.match(text(), /names its containers client-a\./)
  await submit()

  const [environment, ...rest] = await savedEnvironments() ?? []
  assert.equal(rest.length, 0)
  assert.match(environment.id, /^[0-9a-f-]{36}$/)
  assert.deepEqual({ ...environment, id: clientA.id }, clientA)
  assert.match(text(), /DBX: client-a-local\. Workspaces: server/)
})

test('edits an environment and keeps its id', async () => {
  await render([clientA])
  await clickButton('Edit')
  await fill('Name', 'renamed')
  await clickButton('Session variables')
  await submit()

  assert.deepEqual(await savedEnvironments(), [{ ...clientA, name: 'renamed', variablesMode: 'session' }])
})

test('deletes an environment after confirming', async () => {
  await render([clientA])
  await clickButton('Edit')
  await clickButton('Delete')
  assert.match(text(), /Delete client-a\?/)
  // The confirmation is portaled at the end of the document, after the button of the form.
  await click(elements('button').filter((entry) => entry.textContent === 'Delete').at(-1))

  assert.deepEqual(await savedEnvironments(), [])
  assert.match(text(), /No environments yet\./)
})

test('rejects a repeated name, a missing connection and a relative path', async () => {
  await render([clientA])
  await clickButton('Add environment')
  await fill('Name', 'CLIENT-A')
  await fill('Variables file (optional)', 'env/client.env')
  await submit()

  assert.match(text(), /Another environment already has this name\./)
  assert.match(text(), /Choose a connection\./)
  assert.match(text(), /Write the full path of the file\./)
  assert.equal(field('Name').getAttribute('aria-invalid'), 'true')
  assert.equal(await savedEnvironments(), undefined)
})

test('says when DBX is not set up', async () => {
  connectionsResult = { status: 'not-found' }
  await render([])
  await clickButton('Add environment')

  assert.match(text(), /DBX is not set up in any agent on this computer\./)
})

test('retries after the connections could not be read', async () => {
  connectionsResult = { status: 'error', message: 'timed out' }
  await render([])
  await clickButton('Add environment')
  assert.match(text(), /Could not read the DBX connections\. timed out/)

  connectionsResult = connections
  await clickButton('Retry')
  assert.equal(elements('button').some((entry) => entry.getAttribute('aria-label')?.startsWith('DBX connection:')), true)
})

test('warns about a missing file, a deleted connection and no workspaces', async () => {
  missing = [clientA.variablesFile]
  await render([{ ...clientA, connectionId: 'gone', workspaceIds: [] }])

  assert.match(text(), /The file is not there\./)
  assert.match(text(), /This connection is no longer in DBX\./)
  assert.match(text(), /Without workspaces, you cannot choose it in any\./)
})
