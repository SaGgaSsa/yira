import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import test from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'

const require = createRequire(import.meta.url)
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const cssExtensions = require.extensions as Record<string, (module: NodeModule, filename: string) => void>
cssExtensions['.css'] = () => {}

// tsx compiles required TypeScript files to CommonJS, so mocks placed in require.cache apply.
const loadModule = require as <T>(id: string) => T
const { getTileNotificationCopy } = loadModule<typeof import('./TileEditorDialog')>('./TileEditorDialog.tsx')
const {
  isWakeOnLanConfigValid,
  normalizeValue,
} = loadModule<typeof import('./WorkspaceDialog')>('./WorkspaceDialog.tsx')
const {
  getRemotePreparationMessageKey,
  RemoteTerminalPreparingNotice,
  RemoteTerminalReconnectNotice,
  subscribeToRemotePreparationProgress,
  attachTerminalRuntimeHost,
  shouldCloseExitedAgentTile,
} = loadModule<typeof import('./TerminalTile')>('./TerminalTile.tsx')

const preparationMessageCases = [
  ['checking', 'terminal.wakeOnLanPreparing'],
  ['packet-sent', 'terminal.wakeOnLanPacketSent'],
  ['host-online', 'terminal.wakeOnLanHostOnline'],
  ['ssh-ready', 'terminal.wakeOnLanSshReady'],
  ['unconfirmed', 'terminal.wakeOnLanUnconfirmed'],
] as const

for (const [status, expectedKey] of preparationMessageCases) {
  if (getRemotePreparationMessageKey(status) !== expectedKey) {
    throw new Error(`Wake-on-LAN preparation status must map to ${expectedKey}`)
  }
}

let progressCallback: (status: 'checking' | 'packet-sent' | 'host-online' | 'ssh-ready' | 'unconfirmed') => void = () => {}
let progressUnsubscribeCalls = 0
const receivedProgressStatuses: string[] = []
let subscribedWorkspaceId = ''
const releaseProgress = subscribeToRemotePreparationProgress(
  (workspaceId, callback) => {
    subscribedWorkspaceId = workspaceId
    progressCallback = callback
    return () => {
      progressUnsubscribeCalls += 1
    }
  },
  'workspace-progress',
  (status) => {
    receivedProgressStatuses.push(status)
  },
)
progressCallback('packet-sent')
releaseProgress()
progressCallback('host-online')
releaseProgress()
if (progressUnsubscribeCalls !== 1) {
  throw new Error('remote preparation progress cleanup must run once')
}
if (subscribedWorkspaceId !== 'workspace-progress') {
  throw new Error('remote preparation progress must subscribe for the active workspace')
}
if (receivedProgressStatuses.join(',') !== 'packet-sent') {
  throw new Error('late remote preparation progress must not reach a cancelled tile')
}

test('attaches a runtime host and parks it once during cleanup', () => {
  const target = { workspaceId: 'workspace-host', tileId: 'tile-host' }
  const host = {} as HTMLElement
  const viewOptions = {
    visible: true,
    edgeToEdge: false,
    autoFocus: false,
    fontSize: 14,
    fontFamily: "'IBM Plex Mono', 'JetBrains Mono', 'Consolas', monospace",
    themeId: 'yira-default' as const,
    notificationsMuted: false,
    workspaceRootPath: '',
    onFocus: () => {},
  }
  let attachCalls = 0
  let parkCalls = 0
  let disposeCalls = 0
  let destroyCalls = 0
  let detachCalls = 0
  const runtime: Parameters<typeof attachTerminalRuntimeHost>[0] & {
    dispose: () => Promise<void>
  } = {
    attachHost: (receivedHost, receivedOptions) => {
      attachCalls += 1
      assert.equal(receivedHost, host)
      assert.deepEqual(receivedOptions, viewOptions)
    },
    dispose: async () => {
      disposeCalls += 1
    },
  }
  const registry: Parameters<typeof attachTerminalRuntimeHost>[3] & {
    destroy: () => void
    detach: () => void
  } = {
    park: (receivedTarget) => {
      parkCalls += 1
      assert.deepEqual(receivedTarget, target)
    },
    destroy: () => {
      destroyCalls += 1
    },
    detach: () => {
      detachCalls += 1
    },
  }

  const cleanup = attachTerminalRuntimeHost(runtime, host, viewOptions, registry, target)
  assert.equal(attachCalls, 1)
  assert.equal(parkCalls, 0)

  cleanup()
  assert.equal(parkCalls, 1)
  assert.equal(disposeCalls, 0)
  assert.equal(destroyCalls, 0)
  assert.equal(detachCalls, 0)
})

const preloadSource = await readFile(resolve(repositoryRoot, 'src/preload/index.ts'), 'utf8')
const electronTypesSource = await readFile(resolve(repositoryRoot, 'src/renderer/src/electron.d.ts'), 'utf8')

if (!preloadSource.includes('terminalSessionDataChannel') || !preloadSource.includes('terminalSessionExitChannel')) {
  throw new Error('terminal preload listeners must use canonical identity channel helpers')
}
if (preloadSource.includes('`terminal:data:${tileId}`') || preloadSource.includes('`terminal:exit:${tileId}`')) {
  throw new Error('terminal preload listeners must not build channels from tile ids')
}
if (!preloadSource.includes("ipcRenderer.invoke('terminal:attach', identity)")) {
  throw new Error('terminal preload must attach a session after registering listeners')
}
if (!electronTypesSource.includes('create: (target: TerminalSessionTarget')) {
  throw new Error('terminal create must accept a workspace-scoped target')
}
if (!electronTypesSource.includes('write: (identity: TerminalSessionIdentity')) {
  throw new Error('terminal write must require a complete session identity')
}
for (const operation of ['resize', 'destroy', 'detach', 'acknowledgeAgentAlert', 'onData', 'onExit']) {
  if (!electronTypesSource.includes(`${operation}: (identity: TerminalSessionIdentity`)) {
    throw new Error(`terminal ${operation} must require a complete session identity`)
  }
}
const hiddenReconnectNotice = renderToStaticMarkup(
  createElement(RemoteTerminalReconnectNotice, {
    visible: false,
    reconnecting: false,
    onReconnect: () => undefined,
  }),
)
if (hiddenReconnectNotice !== '') {
  throw new Error('connected terminals must not show the SSH reconnect notice')
}

const reconnectNotice = renderToStaticMarkup(
  createElement(RemoteTerminalReconnectNotice, {
    visible: true,
    reconnecting: false,
    onReconnect: () => undefined,
  }),
)
if (!reconnectNotice.includes('SSH connection closed') || !reconnectNotice.includes('Reconnect')) {
  throw new Error('disconnected SSH terminals must show a reconnect action')
}
if (!reconnectNotice.includes('role="status"') || !reconnectNotice.includes('aria-live="polite"')) {
  throw new Error('the SSH reconnect notice must announce its dynamic status accessibly')
}

const hiddenPreparingNotice = renderToStaticMarkup(
  createElement(RemoteTerminalPreparingNotice, {
    visible: false,
    message: 'Preparando computadora remota…',
  }),
)
if (hiddenPreparingNotice !== '') {
  throw new Error('the remote preparation overlay must stay hidden when preparation is inactive')
}

const preparingNotice = renderToStaticMarkup(
  createElement(RemoteTerminalPreparingNotice, {
    visible: true,
    message: 'Preparando computadora remota…',
  }),
)
if (!preparingNotice.includes('Preparando computadora remota…')) {
  throw new Error('the remote preparation overlay must show its accessible status message')
}
if (!preparingNotice.includes('role="status"') || !preparingNotice.includes('aria-live="polite"')) {
  throw new Error('the remote preparation overlay must announce its dynamic status accessibly')
}
if (!preparingNotice.includes('animate-spin') || preparingNotice.includes('<button')) {
  throw new Error('the remote preparation overlay must show a spinner without a button')
}

if (!isWakeOnLanConfigValid(undefined)) {
  throw new Error('an absent Wake-on-LAN configuration must be valid')
}
if (!isWakeOnLanConfigValid({ enabled: false, macAddress: 'invalid' })) {
  throw new Error('a disabled Wake-on-LAN configuration must not block saving')
}
if (!isWakeOnLanConfigValid({ enabled: true, macAddress: 'aa-bb-cc-dd-ee-ff', broadcastAddress: '', port: 9 })) {
  throw new Error('an enabled Wake-on-LAN configuration must accept hyphenated MAC addresses')
}
if (isWakeOnLanConfigValid({ enabled: true, macAddress: 'aa:bb:cc:dd:ee' })) {
  throw new Error('an incomplete Wake-on-LAN MAC address must be invalid')
}
if (isWakeOnLanConfigValid({ enabled: true, macAddress: 'aa:bb:cc:dd:ee:ff', broadcastAddress: 'not-an-ip' })) {
  throw new Error('an invalid Wake-on-LAN broadcast address must be invalid')
}
if (isWakeOnLanConfigValid({ enabled: true, macAddress: 'aa:bb:cc:dd:ee:ff', port: 65536 })) {
  throw new Error('an out-of-range Wake-on-LAN UDP port must be invalid')
}

const normalizedDialogValue = normalizeValue({
  type: 'canvas',
  name: ' Workspace ',
  rootFolderPath: '',
  initialCommand: '',
  terminalHistoryEnabled: true,
  remoteTerminal: {
    host: 'host',
    user: 'user',
    port: 22,
    wakeOnLan: {
      enabled: true,
      macAddress: ' aa-bb-cc-dd-ee-ff ',
      broadcastAddress: ' 192.168.1.255 ',
      port: 9,
    },
  },
  agentProviders: {
    claude: { enabled: true, args: [] },
    codex: { enabled: true, args: [] },
  },
  sourceControlRepositoryPaths: [],
})
if (normalizedDialogValue.remoteTerminal.wakeOnLan?.macAddress !== 'aa-bb-cc-dd-ee-ff') {
  throw new Error('normalizeValue must preserve the Wake-on-LAN MAC value')
}
if (normalizedDialogValue.remoteTerminal.wakeOnLan?.broadcastAddress !== '192.168.1.255') {
  throw new Error('normalizeValue must preserve the Wake-on-LAN broadcast value')
}

const translate = (key: string): string => key
const terminalCopy = getTileNotificationCopy('terminal', translate)
if (terminalCopy.label !== 'settings.terminalActivity') {
  throw new Error('terminal editor copy must describe activity, not native notifications')
}
if (terminalCopy.description !== 'settings.terminalActivityDescription') {
  throw new Error('terminal editor copy must describe output counters without native attention')
}

test('agent tiles close only when the user exits the agent', () => {
  const agentTile = { agent: { provider: 'claude' as const } }
  assert.equal(shouldCloseExitedAgentTile(agentTile, null), false)
  assert.equal(shouldCloseExitedAgentTile(agentTile, { exitCode: 0 }), true)
  assert.equal(shouldCloseExitedAgentTile(agentTile, { exitCode: 130 }), true)
  assert.equal(shouldCloseExitedAgentTile(agentTile, { exitCode: 0xC000013A }), true)
  assert.equal(shouldCloseExitedAgentTile(agentTile, { exitCode: 1 }), false)
  assert.equal(shouldCloseExitedAgentTile({}, { exitCode: 0 }), false)
  assert.equal(shouldCloseExitedAgentTile({ ...agentTile, terminalConnection: 'remote-ssh' }, { exitCode: 0 }), false)
})
