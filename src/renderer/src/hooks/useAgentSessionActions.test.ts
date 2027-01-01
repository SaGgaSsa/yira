import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { AgentActiveSession, AgentSessionPinResult, TileState } from '@shared/types'
import { i18n, initializeI18n } from '../i18n'
import { clickButton, flushReact, installTestDom } from '../testing/testDom'

const document = installTestDom()

let failPin: ((error: Error) => void) | undefined
let finishPin: ((result: AgentSessionPinResult) => void) | undefined
Object.assign(globalThis, {
  electron: {
    agents: {
      pinSession: () => new Promise<AgentSessionPinResult>((resolve, reject) => {
        finishPin = resolve
        failPin = reject
      }),
    },
  },
})

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { AppDialogHost } = await import('../components/AppDialogHost')
const { useCanvasStore } = await import('../store/canvasStore')
const { useAgentSessionActions } = await import('./useAgentSessionActions')

const originalAgent = { provider: 'claude' as const }
const tile: TileState = {
  id: 'tile-1',
  type: 'terminal',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  zIndex: 1,
  agent: originalAgent,
}
useCanvasStore.setState({ tiles: [tile] })

const session = {
  workspaceId: 'one',
  tileId: 'tile-1',
  sessionId: 'session-1',
  provider: 'claude',
  status: 'done',
  startedAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt: '2026-01-01T00:00:00.000Z',
  botId: 'bot-1234',
  environmentIds: ['client-a'],
} as AgentActiveSession

let actions!: ReturnType<typeof useAgentSessionActions>
function Probe(): null {
  actions = useAgentSessionActions({
    activeWorkspaceId: 'one',
    sessions: [session],
    defaultProfile: { id: 'bash' },
    agentTilesEnabled: true,
    closeSessionDialog: () => {},
    openSession: () => {},
    canOpenSessionInSplit: () => false,
    closeAgentsSession: async () => true,
  })
  return null
}

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
root.render(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(AppDialogHost)))
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

test('puts the tile back as it was when pinning its session fails', async () => {
  actions.pinSessionTileById('tile-1')
  await flushReact()
  await clickButton(i18n.t('agentsView.pinSessionConfirm'))
  const pinning = useCanvasStore.getState().tiles[0]
  assert.equal(pinning.shellProfileId, 'bash')
  assert.deepEqual(pinning.agent, {
    provider: 'claude',
    sessionId: 'session-1',
    botId: 'bot-1234',
    environmentIds: ['client-a'],
  })

  assert.ok(failPin)
  failPin(new Error('daemon unavailable'))
  await flushReact()
  const restored = useCanvasStore.getState().tiles[0]
  assert.equal(restored.shellProfileId, undefined)
  assert.deepEqual(restored.agent, originalAgent)
  assert.match(document.body.textContent ?? '', /daemon unavailable/)
})

test('keeps the bot and the environments of the session in the pinned tile', async () => {
  useCanvasStore.setState({ tiles: [tile] })
  actions.pinSessionTileById('tile-1')
  await flushReact()
  await clickButton(i18n.t('agentsView.pinSessionConfirm'))
  assert.ok(finishPin)
  finishPin({
    provider: 'claude',
    sessionId: 'session-1',
    cwd: 'packages/app',
    botId: 'bot-1234',
    environmentIds: ['client-a'],
  })
  await flushReact()
  assert.deepEqual(useCanvasStore.getState().tiles[0].agent, {
    provider: 'claude',
    sessionId: 'session-1',
    cwd: 'packages/app',
    botId: 'bot-1234',
    environmentIds: ['client-a'],
  })
})
