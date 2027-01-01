import assert from 'node:assert/strict'
import test from 'node:test'
import React, { useMemo } from 'react'
import type { Environment } from '@shared/environments'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import type { AgentActiveSession, AgentSessionEnvironmentsInput, TileState } from '@shared/types'
import { initializeI18n } from '../i18n'
import { clickButton, flushReact, installTestDom, TestEvent } from '../testing/testDom'

const document = installTestDom()
Object.getPrototypeOf(document.createElement('div')).constructor.prototype.getBoundingClientRect = () => (
  { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }
)
await initializeI18n('en')

const calls: string[] = []
let applyError: Error | null = null
let workSessions: Array<{ workspaceId: string; tileId: string }> = []

Object.assign(globalThis, {
  electron: {
    agents: {
      setSessionEnvironments: async (input: AgentSessionEnvironmentsInput) => {
        calls.push(`set ${input.workspaceId}/${input.tileId} ${input.environmentIds.join(',')}`)
        if (applyError) throw applyError
      },
    },
    terminal: { destroyCurrent: async () => { calls.push('destroy pty') } },
    work: {
      snapshot: async () => ({ sessions: workSessions }),
      onChanged: () => () => {},
    },
  },
})

const ReactDOM = await import('react-dom/client')
const { useCanvasStore } = await import('../store/canvasStore')
const { registerAgentTerminal } = await import('../utils/agentTerminalControls')
const { useAgentTileEnvironments } = await import('../hooks/useAgentTileEnvironments')
const { AgentEnvironmentChip } = await import('./AgentEnvironmentChip')
const { AgentSessionTileContext } = await import('./AgentSessionTileContext')
const { AppDialogHost } = await import('./AppDialogHost')

function environment(id: string, workspaceIds = ['one']): Environment {
  return {
    id,
    name: id,
    workspaceIds,
    variablesFile: '',
    variablesMode: 'compose',
  }
}

const environments = [environment('client-a'), environment('client-b')]

function agentTile(agent: TileState['agent']): TileState {
  return { id: 'tile-1', type: 'terminal', x: 0, y: 0, width: 400, height: 300, zIndex: 1, agent }
}

const temporaryTile = agentTile({ provider: 'claude', sessionId: 'session-1', surface: 'agents-view' })

function session(overrides: Partial<AgentActiveSession> = {}): AgentActiveSession {
  return {
    workspaceId: 'one',
    tileId: 'tile-1',
    sessionId: 'session-1',
    provider: 'claude',
    surface: 'agents-view',
    status: 'done',
    startedAt: '2026-01-01T00:00:00.000Z',
    lastActivityAt: '2026-01-01T00:00:00.000Z',
    environmentIds: ['client-a'],
    ...overrides,
  }
}

const registry = {
  destroy: async (_target: TerminalSessionTarget, destroyPty?: boolean) => { calls.push(`release view ${destroyPty}`) },
  destroyWorkspace: async () => {},
  pruneWorkspace: async () => {},
}

function Harness({ tileFromStore, tile, sessions, offered, dbxEnabled }: {
  tileFromStore: boolean
  tile: TileState
  sessions: AgentActiveSession[]
  offered: Environment[]
  dbxEnabled: boolean
}): React.ReactElement {
  const stored = useCanvasStore((state) => state.tiles[0])
  const tileEnvironments = useAgentTileEnvironments({ workspaceId: 'one', sessions, environments: offered, dbxEnabled, registry })
  const value = useMemo(() => ({
    getPinState: () => null,
    pinSessionTile: () => {},
    environments: tileEnvironments,
  }), [tileEnvironments])
  return (
    <AgentSessionTileContext.Provider value={value}>
      <AgentEnvironmentChip tile={tileFromStore ? stored : tile} />
      <AppDialogHost />
    </AgentSessionTileContext.Provider>
  )
}

let root: ReturnType<typeof ReactDOM.createRoot> | null = null
let container: any = null
let unregister: (() => void) | null = null

async function render(options: {
  tile?: TileState
  sessions?: AgentActiveSession[]
  offered?: Environment[]
  tileFromStore?: boolean
  dbxEnabled?: boolean
} = {}): Promise<void> {
  const tile = options.tile ?? temporaryTile
  useCanvasStore.setState({ tiles: [tile], activeWorkspaceId: 'one' })
  container = document.body.appendChild(document.createElement('div'))
  root = ReactDOM.createRoot(container)
  root.render(
    <Harness
      tile={tile}
      tileFromStore={options.tileFromStore ?? false}
      sessions={options.sessions ?? [session()]}
      offered={options.offered ?? environments}
      dbxEnabled={options.dbxEnabled ?? true}
    />,
  )
  await flushReact()
}

function elements(tagName: string): any[] {
  return Array.from(document.body.getElementsByTagName(tagName))
}

function chip(): any {
  return elements('button').find((button) => button.getAttribute('aria-label')?.startsWith('Environments: ')) ?? null
}

function menu(): any {
  return elements('div').find((div) => div.getAttribute('role') === 'dialog') ?? null
}

async function click(element: any): Promise<void> {
  element.dispatchEvent(new TestEvent('click', { bubbles: true, button: 0 }))
  await flushReact()
}

async function toggle(name: string): Promise<void> {
  await click(elements('div').find((div) => div.getAttribute('role') === 'option' && div.textContent.startsWith(name)))
}

function restartButton(): any {
  return elements('button').find((button) => button.textContent === 'Restart with these') ?? null
}

test.beforeEach(() => {
  calls.length = 0
  applyError = null
  workSessions = []
})

test.afterEach(async () => {
  unregister?.()
  unregister = null
  root?.unmount()
  root = null
  container?.parentNode?.removeChild(container)
  await flushReact()
})

test('names the environments of the session, also the removed ones', async () => {
  await render({ sessions: [session({ environmentIds: ['client-a', 'gone'] })] })

  assert.equal(chip().textContent, 'client-a, Removed environment')
})

test('shows only an icon without a choice, and nothing when the workspace offers none', async () => {
  await render({ sessions: [session({ environmentIds: undefined })] })
  assert.equal(chip().getAttribute('aria-label'), 'Environments: No environment')
  assert.equal(chip().textContent, '')
  root?.unmount()
  container.parentNode.removeChild(container)

  await render({
    sessions: [session({ environmentIds: undefined })],
    offered: [environment('elsewhere', ['other'])],
  })
  assert.equal(chip(), null)
})

test('with DBX off offers nothing, and only shows what a tile already has', async () => {
  await render({ sessions: [session({ environmentIds: undefined })], dbxEnabled: false })
  assert.equal(chip(), null)
  root?.unmount()
  container.parentNode.removeChild(container)

  await render({ dbxEnabled: false })
  assert.equal(chip().textContent, 'client-a')
  await click(chip())
  assert.deepEqual(
    elements('div').filter((div) => div.getAttribute('role') === 'option').map((div) => div.textContent),
    ['NoneYour own DBX setup'],
  )
})

test('restarts only after the button, with the marked environments', async () => {
  let reconnected = 0
  unregister = registerAgentTerminal({ workspaceId: 'one', tileId: 'tile-1' }, {
    restart: async () => {},
    reconnect: async () => { reconnected += 1 },
  })
  await render()
  await click(chip())
  assert.equal(restartButton().hasAttribute('disabled'), true)

  await toggle('client-b')
  assert.deepEqual(calls, [])
  assert.equal(restartButton().hasAttribute('disabled'), false)
  await click(restartButton())

  assert.deepEqual(calls, ['set one/tile-1 client-a,client-b'])
  assert.equal(reconnected, 1)
  assert.equal(menu(), null)
})

test('lets go of the view of a replaced session when its terminal is not on screen', async () => {
  await render()
  await click(chip())
  await toggle('client-a')
  await click(restartButton())

  assert.deepEqual(calls, ['set one/tile-1 ', 'release view false'])
})

test('changes nothing when the menu is closed without the button', async () => {
  await render()
  await click(chip())
  await toggle('client-b')
  await click(chip())

  assert.deepEqual(calls, [])
  assert.equal(chip().textContent, 'client-a')
  await click(chip())
  assert.equal(restartButton().hasAttribute('disabled'), true)
})

test('asks before interrupting a working agent', async () => {
  await render({ sessions: [session({ status: 'working' })] })
  await click(chip())
  await toggle('client-b')
  await click(restartButton())
  assert.match(document.body.textContent, /The agent is still working/)
  await clickButton('Cancel')

  assert.deepEqual(calls, [])
})

test('shows why the session could not restart and keeps what it had', async () => {
  applyError = new Error("Error invoking remote method 'x': Error: Yira does not know the conversation of this session yet. Open a new one.")
  let reconnected = 0
  unregister = registerAgentTerminal({ workspaceId: 'one', tileId: 'tile-1' }, {
    restart: async () => {},
    reconnect: async () => { reconnected += 1 },
  })
  await render()
  await click(chip())
  await toggle('client-b')
  await click(restartButton())

  assert.match(document.body.textContent, /Could not change the environments/)
  assert.match(document.body.textContent, /Yira does not know the conversation of this session yet\. Open a new one\./)
  assert.doesNotMatch(document.body.textContent, /remote method/)
  assert.equal(chip().textContent, 'client-a')
  assert.equal(chip().hasAttribute('disabled'), false)
  assert.equal(reconnected, 0)
})

test('does not open on a session of a work', async () => {
  workSessions = [{ workspaceId: 'one', tileId: 'tile-1' }]
  await render()

  assert.equal(chip().getAttribute('title'), 'The environments of this session come from its work.')
  assert.equal(chip().getAttribute('aria-disabled'), 'true')
  await click(chip())
  assert.equal(menu(), null)
})

test('updates a saved agent tile and restarts its agent', async () => {
  const seen: Array<string[] | undefined> = []
  unregister = registerAgentTerminal({ workspaceId: 'one', tileId: 'tile-1' }, {
    restart: async () => { seen.push(useCanvasStore.getState().tiles[0].agent?.environmentIds) },
    reconnect: async () => {},
  })
  await render({
    tile: agentTile({ provider: 'claude', sessionId: 'session-1', environmentIds: ['client-a'] }),
    tileFromStore: true,
    sessions: [],
  })
  await click(chip())
  await toggle('client-b')
  await click(restartButton())
  assert.deepEqual(seen, [['client-a', 'client-b']])
  assert.equal(chip().textContent, 'client-a, client-b')

  await click(chip())
  await toggle('None')
  await click(restartButton())
  assert.deepEqual(useCanvasStore.getState().tiles[0].agent, { provider: 'claude', sessionId: 'session-1' })
})

test('goes back and restarts again when a saved tile cannot start with the new ones', async () => {
  const seen: Array<string[] | undefined> = []
  unregister = registerAgentTerminal({ workspaceId: 'one', tileId: 'tile-1' }, {
    restart: async () => {
      seen.push(useCanvasStore.getState().tiles[0].agent?.environmentIds)
      if (seen.length === 1) throw new Error('DBX is not set up')
    },
    reconnect: async () => {},
  })
  await render({
    tile: agentTile({ provider: 'claude', sessionId: 'session-1', environmentIds: ['client-a'] }),
    tileFromStore: true,
    sessions: [],
  })
  await click(chip())
  await toggle('client-b')
  await click(restartButton())

  assert.deepEqual(seen, [['client-a', 'client-b'], ['client-a']])
  assert.deepEqual(useCanvasStore.getState().tiles[0].agent?.environmentIds, ['client-a'])
  assert.match(document.body.textContent, /DBX is not set up/)
})
