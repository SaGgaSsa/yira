import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import React from 'react'
import type { DbxConnectionsResult, Environment, EnvironmentVariablesResult } from '@shared/environments'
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
  connections: [{ id: 'db-a', name: 'client-a', type: 'postgres' }],
}
const variables: EnvironmentVariablesResult = {
  status: 'ok',
  variables: [{ name: 'DB_PASSWORD', value: 'secret' }],
}
let connectionsResult: DbxConnectionsResult = connections
let variablesResult: EnvironmentVariablesResult = variables
let missing: string[] = []
let listCalls = 0
const readPaths: string[] = []
const opened: string[] = []
const copied: string[] = []

Object.assign(globalThis, {
  electron: {
    settings: { save: async (settings: UserSettings) => { saved.push(structuredClone(settings)) } },
    terminal: { setAgentAlertsEnabled: async () => undefined },
    agents: { detect: async () => null },
    shell: { openExternal: async (url: string) => { opened.push(url) } },
    clipboard: { writeText: async (text: string) => { copied.push(text) } },
    window: {
      getBackgroundMaterialState: async () => ({ supported: ['none'], active: 'none', requiresRestart: false }),
      setBackgroundMaterial: async () => ({ supported: ['none'], active: 'none', requiresRestart: false }),
    },
    workspace: { list: async () => [{ id: 'server', name: 'server' }] },
    environments: {
      listConnections: async () => {
        listCalls += 1
        return connectionsResult
      },
      readVariables: async (path: string) => {
        readPaths.push(path)
        return variablesResult
      },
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
  workspaceIds: ['server'],
  variablesFile: 'D:\\env\\client-a.env',
  variablesMode: 'compose',
}

let root: ReturnType<typeof ReactDOM.createRoot> | null = null
let container: any = null

async function render(environments: Environment[], dbxEnabled = true): Promise<void> {
  useSettingsStore.setState({ ...DEFAULT_USER_SETTINGS, dbx: { enabled: dbxEnabled }, environments, loaded: true })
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

/** Longer than the wait before the variables file is read. */
async function waitForVariables(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 350))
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
  variablesResult = variables
  missing = []
  listCalls = 0
  readPaths.length = 0
  opened.length = 0
  copied.length = 0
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
  await choose('Workspaces where you can choose it', 'server')
  await clickButton('Browse')
  assert.match(text(), /COMPOSE_PROJECT_NAMEclient-a/)
  await submit()

  const [environment, ...rest] = await savedEnvironments() ?? []
  assert.equal(rest.length, 0)
  assert.match(environment.id, /^[0-9a-f-]{36}$/)
  assert.deepEqual({ ...environment, id: clientA.id }, clientA)
  assert.match(text(), /Workspaces: server/)
  assert.doesNotMatch(text(), /DBX: /)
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

test('rejects a repeated name and a relative path', async () => {
  await render([clientA])
  await clickButton('Add environment')
  await fill('Name', 'CLIENT-A')
  await fill('Variables file (optional)', 'env/client.env')
  await waitForVariables()
  await submit()

  assert.deepEqual(readPaths, [])
  assert.match(text(), /Another environment already has this name\./)
  assert.match(text(), /Write the full path of the file\./)
  assert.equal(field('Name').getAttribute('aria-invalid'), 'true')
  assert.equal(await savedEnvironments(), undefined)
})

test('turns DBX on, and does not ask it anything while it is off', async () => {
  await render([clientA], false)
  await clickButton('Edit')
  await fill('Name', 'unknown')

  assert.equal(listCalls, 0)
  assert.doesNotMatch(text(), /connection named|How to load the DBX MCP server|Check again/)
  await click(elements('a').find((link) => link.textContent === 'DBX on GitHub'))
  assert.deepEqual(opened, ['https://github.com/t8y2/dbx'])

  const toggle = elements('input').find((input) => input.getAttribute('role') === 'switch')
  toggle.type = 'checkbox'
  toggle.checked = true
  await click(toggle)
  await windowBufferRegistry.flush()

  assert.deepEqual(saved.at(-1)?.dbx, { enabled: true })
  assert.equal(listCalls, 1)
  assert.match(text(), /DBX found: 1 connection/)
  assert.match(text(), /DBX has no connection named “unknown”\./)
})

test('opens the guide when DBX is not set up, and copies its commands', async () => {
  connectionsResult = { status: 'not-found' }
  await render([])

  assert.match(text(), /DBX is not set up in any agent on this computer\./)
  assert.equal(elements('details').length, 0)
  assert.match(text(), /claude mcp add --scope user dbx -- dbx-mcp-server/)
  assert.match(text(), /codex mcp add dbx -- dbx-mcp-server/)
  const command = 'npm install -g @dbx-app/mcp-server'
  await click(elements('button').find((entry) => entry.getAttribute('aria-label') === `Copy ${command}`))
  assert.deepEqual(copied, [command])
})

test('checks DBX again after the connections could not be read', async () => {
  connectionsResult = { status: 'error', message: 'timed out' }
  await render([])
  assert.match(text(), /Could not read the DBX connections\. timed out/)
  assert.equal(elements('details').length, 1)

  connectionsResult = connections
  await clickButton('Check again')
  assert.match(text(), /DBX found: 1 connection/)
})

test('says which connection the name uses, and saves without one', async () => {
  connectionsResult = {
    status: 'ok',
    connections: [
      { id: 'db-a', name: 'client-a', type: 'postgres' },
      { id: 'db-1', name: 'twice', type: 'postgres' },
      { id: 'db-2', name: 'twice', type: 'mysql' },
    ],
  }
  await render([])
  await clickButton('Add environment')
  await fill('Name', 'client-a')
  assert.match(text(), /Uses the DBX connection “client-a”\./)
  assert.match(text(), /DBX_MCP_SCOPE_CONNECTION_IDSdb-a/)

  await fill('Name', 'twice')
  assert.match(text(), /DBX has several connections named “twice”\./)
  assert.doesNotMatch(text(), /DBX_MCP_SCOPE_CONNECTION_IDS/)

  await fill('Name', 'client-b')
  assert.match(text(), /DBX has no connection named “client-b”\./)
  await submit()

  assert.equal((await savedEnvironments())?.[0].name, 'client-b')
  assert.match(text(), /DBX has no connection named “client-b”\./)
})

test('shows the variables of each mode, with the values of the file hidden until asked', async () => {
  await render([clientA])
  await clickButton('Edit')
  await waitForVariables()

  assert.deepEqual(readPaths, [clientA.variablesFile])
  assert.match(text(), /docker compose up reads the file/)
  assert.match(text(), /such as npm start/)
  assert.match(text(), /COMPOSE_ENV_FILESD:\\env\\client-a\.env/)
  assert.match(text(), /Variables in the file, which Docker Compose readsDB_PASSWORD•••/)
  assert.doesNotMatch(text(), /secret/)
  await clickButton('Show values')
  assert.match(text(), /DB_PASSWORDsecret/)
  await clickButton('Hide values')
  assert.doesNotMatch(text(), /secret/)

  await clickButton('Session variables')
  assert.doesNotMatch(text(), /COMPOSE_/)
  assert.match(text(), /which the agent session and the application it starts receiveDB_PASSWORD•••/)
  assert.match(text(), /They apply when the session has a single environment/)
})

test('says when the variables file is not there, cannot be read or is empty', async () => {
  variablesResult = { status: 'missing' }
  await render([clientA])
  await clickButton('Edit')
  await waitForVariables()
  assert.match(text(), /The file is not there\./)

  variablesResult = { status: 'error' }
  await clickButton('Read again')
  await waitForVariables()
  assert.match(text(), /The file could not be read\./)

  variablesResult = { status: 'ok', variables: [] }
  await clickButton('Read again')
  await waitForVariables()
  assert.match(text(), /Write each one as NAME=value\./)
})

test('warns about a missing file, a missing connection and no workspaces', async () => {
  missing = [clientA.variablesFile]
  await render([{ ...clientA, name: 'gone', workspaceIds: [] }])

  assert.match(text(), /The file is not there\./)
  assert.match(text(), /DBX has no connection named “gone”\./)
  assert.match(text(), /Without workspaces, you cannot choose it in any\./)
})
