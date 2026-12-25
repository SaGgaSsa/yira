import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type {
  AgentAlertEvent,
  AgentAlertNotificationRequest,
  AgentAlertNotificationTarget,
  WorkspaceMetadata,
} from '@shared/types'
import { initializeI18n } from '../i18n'
import { flushReact, installTestDom } from '../testing/testDom'

const document = installTestDom()
// An unfocused window is what makes an alert show a desktop notification.
document.hasFocus = () => false

let emitAlert: ((event: AgentAlertEvent) => void) | undefined
let clickAlert: ((target: AgentAlertNotificationTarget) => void) | undefined
const shown: AgentAlertNotificationRequest[] = []
Object.assign(globalThis, {
  electron: {
    agents: {
      onAlert: (callback: (event: AgentAlertEvent) => void) => {
        emitAlert = callback
        return () => { emitAlert = undefined }
      },
    },
    notifications: {
      onAgentAlertClicked: (callback: (target: AgentAlertNotificationTarget) => void) => {
        clickAlert = callback
        return () => { clickAlert = undefined }
      },
      showAgentAlert: async (request: AgentAlertNotificationRequest) => {
        shown.push(request)
        return true
      },
    },
  },
})

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { useZenStore } = await import('../store/zenStore')
const { useAgentAlerts } = await import('./useAgentAlerts')

const workspace = { id: 'one', name: 'Alpha', config: { type: 'canvas' } } as WorkspaceMetadata
const calls: unknown[][] = []
const options = {
  workspaceMetadata: [workspace],
  goToWorkspaceTerminal: (...args: unknown[]) => { calls.push(['terminal', ...args]) },
  openAgentsViewSession: (...args: unknown[]) => { calls.push(['agents-view', ...args]) },
  closeTileMenu: () => { calls.push(['close-menu']) },
}
function Probe(): null {
  useAgentAlerts(options)
  return null
}

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
root.render(React.createElement(Probe))
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

function alert(workspaceId: string): AgentAlertEvent {
  return {
    tileId: 'tile-1',
    workspaceId,
    provider: 'claude',
    event: 'completed',
    priority: 'normal',
    sessionTitle: 'Refactor',
    surface: 'agents-view',
  }
}

test('leads a clicked notification to the surface it came from', () => {
  assert.ok(clickAlert)

  clickAlert({ workspaceId: 'one', tileId: 'tile-1', surface: 'agents-view' })
  assert.deepEqual(calls.splice(0), [['close-menu'], ['agents-view', 'one', 'tile-1', 'current-view']])

  clickAlert({ workspaceId: 'one', tileId: 'tile-2', surface: 'tile' })
  assert.deepEqual(calls.splice(0), [['close-menu'], ['terminal', workspace, 'tile-2', 'current-view']])

  clickAlert({ workspaceId: 'gone', tileId: 'tile-2', surface: 'tile' })
  assert.deepEqual(calls.splice(0), [['close-menu']])

  clickAlert({ workspaceId: null, tileId: 'tile-2', surface: 'tile' })
  assert.deepEqual(calls.splice(0), [])
})

test('shows a notification for an alert, and queues it instead during a zen session', () => {
  assert.ok(emitAlert)

  emitAlert(alert('one'))
  assert.equal(shown.length, 1)
  assert.equal(shown[0].tileId, 'tile-1')
  assert.equal(shown[0].surface, 'agents-view')
  assert.match(`${shown[0].title} ${shown[0].body}`, /Alpha/)

  useZenStore.getState().start('focused')
  emitAlert(alert('one'))
  assert.equal(shown.length, 1)
  assert.deepEqual(useZenStore.getState().queuedAlerts.map((entry) => entry.tileId), ['tile-1'])
})
