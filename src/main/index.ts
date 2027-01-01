import { app, BrowserWindow, shell, ipcMain, Menu, clipboard, ClipboardItem, dialog, Notification } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { mkdir, writeFile } from 'fs/promises'
import { is } from '@electron-toolkit/utils'
import { MOD_PANEL_BRIDGE_FILE_ENV } from '@shared/modPanels'
import { normalizeExternalUrl } from '@shared/externalUrl'
import { UNSAVED_CHANGES_ERROR, type AgentActiveSession } from '@shared/types'
import { getWorkspaceRootFolderById, getWorkspaceRootFolders, getWorkspaceSummaries, initWorkspaces, registerWorkspaceIPC } from './ipc/workspace'
import { registerCanvasIPC } from './ipc/canvas'
import {
  registerTerminalIPC,
  initShellProfiles,
  hydrateTerminalSessions,
  shutdownTerminalSessions,
  destroyWorkspaceTerminalSessions,
  stopTerminalDaemonForUpdate,
  stopTerminalProcessActivityMonitor,
  countRunningTerminalSessions,
  writeAgentSessionInput,
} from './ipc/terminal'
import { getEnabledAgentProviders, getEnabledAgentUsageSources, getEnvironments, getWorktreesDirectory, isDbxEnabled, loadStoredUserSettings, registerSettingsIPC } from './ipc/settings'
import { registerNotesIPC } from './ipc/notes'
import { registerEnvironmentsIPC } from './ipc/environments'
import { registerFilesIPC } from './ipc/files'
import { registerGitIPC } from './ipc/git'
import { clearAllWindowAttention, dismissAgentAlertNotificationsOnQuit, registerNotificationIPC } from './ipc/notifications'
import { registerWindowIPC, type WindowClosePreparationBridge } from './ipc/window'
import { registerFloatingTilesIPC } from './ipc/floatingTiles'
import { getAgentSessionCloser, getAgentSessionLauncher, registerAgentsIPC } from './ipc/agents'
import { getBotById, listBots, registerBotsIPC } from './ipc/bots'
import { getRoutineStore, registerRoutinesIPC, setRoutineRunHandler } from './ipc/routines'
import { BotBridge, setActiveBotBridge } from './bots/botBridge'
import { BotCallConfirmBroker } from './bots/botCallConfirm'
import { createBotToolProviders } from './bots/botTools'
import { agentSessionRegistry } from './agents/registry'
import { readAgentSessionTranscript } from './agents/transcript'
import { RoutineScheduler } from './bots/routineScheduler'
import { configureAgentHistoryIndex, flushAgentHistoryIndex } from './agents/historyIndex'
import { registerScriptsIPC } from './ipc/scripts'
import { AgentUsageService } from './agentUsage'
import { AgentUsageIndex } from './agentUsageIndex'
import { readClaudeUsageStatusLinePayload } from './claudeUsageStatusLinePayload'
import {
  APP_ID,
  APP_NAME,
  DEV_APP_ID,
  DEV_APP_NAME,
  DEV_TOAST_ACTIVATOR_CLSID,
  TOAST_ACTIVATOR_CLSID,
  YIRA_HOME,
} from './paths'
import { isUpdateInstallPending, registerUpdateIPC, scheduleStartupUpdateCheck } from './updater'
import { loadWindowState, saveWindowState } from './windowState'
import { coordinateWindowClose, type CloseFailureDecision } from './windowCloseCoordinator'
import { getWindowMaterialOptions, setWindowBackgroundMaterial } from './windowMaterial'
import { getMainLanguage, mainText } from './i18n'
import { registerUnavailableWorkIPC, registerWorkIPC } from './ipc/work'
import { terminalDraftTracker } from './work/terminalDrafts'
import { WorkDelivery } from './work/workDelivery'
import { createWorkSessionOpener } from './work/workSessions'
import { getAgentPromptImageDirectory } from './agents/promptImages'
import { createWorkStore } from './work/workStore'
import type { WorkStore } from './work/workStoreContract'
import { createWorkToolProvider } from './work/workTools'
import { ModPanelBridge } from './modPanelBridge'
import { broadcastModPanelChange, registerModPanelsIPC } from './ipc/modPanels'

const appDisplayName = is.dev ? DEV_APP_NAME : APP_NAME
const REACT_DEVTOOLS_HINT = 'Download the React DevTools'
const appIconPath = is.dev ? join(__dirname, '../../resources/icon.png') : join(process.resourcesPath, 'icon.png')
const WINDOW_STATE_PATH = join(YIRA_HOME, 'window-state.json')
const MOD_PANEL_DISCOVERY_PATH = join(YIRA_HOME, 'run', 'mod-bridge.json')
const modPanelBridge = new ModPanelBridge({
  discoveryFile: MOD_PANEL_DISCOVERY_PATH,
  onChange: broadcastModPanelChange,
})
let workStore: WorkStore | null = null
let workDelivery: WorkDelivery | null = null
const botBridge = new BotBridge({ homeDirectory: YIRA_HOME, getBot: getBotById })
setActiveBotBridge(botBridge)
// Terminals inherit process.env, so mods can find the bridge before any spawns.
process.env[MOD_PANEL_BRIDGE_FILE_ENV] = MOD_PANEL_DISCOVERY_PATH
const supportsTitleBarOverlay = process.platform === 'win32' || process.platform === 'linux'
app.setAppUserModelId(is.dev ? DEV_APP_ID : APP_ID)
if (process.platform === 'win32') {
  app.setToastActivatorCLSID(is.dev ? DEV_TOAST_ACTIVATOR_CLSID : TOAST_ACTIVATOR_CLSID)
}
if (process.env.YIRA_HOME?.trim()) {
  const electronDataDir = join(YIRA_HOME, 'electron-data')
  app.setPath('userData', electronDataDir)
  app.setPath('sessionData', join(electronDataDir, 'session-data'))
  app.setPath('cache', join(electronDataDir, 'cache'))
}
const titleBarOverlay = {
  color: '#111111',
  symbolColor: '#ffffff',
  height: 36,
}
let mainWindow: BrowserWindow | null = null
let closePreparationBridge: WindowClosePreparationBridge | null = null
let closePreparationApproved = false
let closePreparationInFlight: Promise<boolean> | null = null
const CLOSE_PREPARATION_TIMEOUT_MS = 5_000

/** Sends an event to the main window; false when there is no window to receive it. */
function sendToMainWindow(channel: string, payload: unknown): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  mainWindow.webContents.send(channel, payload)
  return true
}

/** Gives bot sessions their Yira tools and wires the user confirmation for bot-to-bot calls. */
function registerBotTools(): void {
  const callConfirmBroker = new BotCallConfirmBroker({
    send: (request) => sendToMainWindow('bots:confirmCall', request),
  })
  ipcMain.handle('bots:confirmCall:respond', (_event, requestId: unknown, allowed: unknown) =>
    callConfirmBroker.respond(requestId, allowed))
  botBridge.setTools(createBotToolProviders({
    getWorkspaces: getWorkspaceSummaries,
    getBots: listBots,
    getLauncher: getAgentSessionLauncher,
    getActiveSessions: () => agentSessionRegistry.snapshot().sessions,
    openSession: (event) => { sendToMainWindow('bots:openSession', event) },
    confirmBotCall: (input) => callConfirmBroker.request(input),
  }))
}

/** Opens the work registry and gives its sessions their tools. Without it, the rest of Yira still runs. */
function registerWork(): void {
  try {
    const store = createWorkStore({
      databasePath: join(YIRA_HOME, 'work.db'),
      images: { directory: join(YIRA_HOME, 'work-images'), sourceDirectory: getAgentPromptImageDirectory(YIRA_HOME) },
    })
    workStore = store
    botBridge.setSessionTools([createWorkToolProvider({ store, getWorkspaces: getWorkspaceSummaries, getEnvironments, isDbxEnabled })])
    const delivery = new WorkDelivery({
      store,
      registry: agentSessionRegistry,
      drafts: terminalDraftTracker,
      write: writeAgentSessionInput,
    })
    workDelivery = delivery
    registerWorkIPC({
      store,
      openSession: createWorkSessionOpener({
        store,
        getLauncher: getAgentSessionLauncher,
        getActiveSessions: () => agentSessionRegistry.snapshot().sessions,
        getWorkspaces: getWorkspaceSummaries,
        getLanguage: getMainLanguage,
        getEnvironments,
        getBot: getBotById,
      }),
      deliverMessage: (messageId) => delivery.forceDeliver(messageId),
    })
    delivery.start()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[main] work registry failed:', message)
    registerUnavailableWorkIPC(message)
  }
}

function closeWork(): void {
  workDelivery?.stop()
  workStore?.close()
  workDelivery = null
  workStore = null
}

/** The text of the last reply of a routine run, or null when the run ended without one. */
async function readLastReply(session: AgentActiveSession): Promise<string | null> {
  const workspaceRoot = await getWorkspaceRootFolderById(session.workspaceId)
  const transcript = await readAgentSessionTranscript(
    { provider: session.provider, identifier: session.sessionId, limit: 1 },
    { workspaceRoot: workspaceRoot ?? undefined },
  )
  const lastEntry = transcript.entries.at(-1)
  return lastEntry?.kind === 'reply' ? lastEntry.text : null
}

function notify(title: string, body: string): void {
  if (Notification.isSupported()) new Notification({ title, body }).show()
}

const routineScheduler = new RoutineScheduler({
  store: getRoutineStore(),
  getBot: getBotById,
  getLauncher: getAgentSessionLauncher,
  getSession: (workspaceId, tileId) => agentSessionRegistry.get(workspaceId, tileId),
  readLastReply,
  closeSession: (workspaceId, tileId) =>
    getAgentSessionCloser()?.({ workspaceId, tileId }).then(() => undefined) ?? Promise.resolve(),
  notify,
})

async function promptClosePreparationFailure(phase: 'flush' | 'persist' | 'terminals', error: unknown): Promise<CloseFailureDecision> {
  const detail = error instanceof Error ? error.message : String(error)
  const options = {
    type: 'warning' as const,
    title: mainText('unsavedFileDrafts'),
    message: phase === 'flush'
      ? mainText('collectDraftsFailed')
      : phase === 'persist'
        ? mainText('saveWorkspaceFailed')
        : mainText('closeTerminalsFailed'),
    detail,
    buttons: [mainText('retry'), mainText('closeWithoutSaving'), mainText('cancel')],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }
  const result = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options)

  if (result.response === 0) return 'retry'
  if (result.response === 1) return 'discard'
  return 'cancel'
}

async function confirmCloseWithUnsavedChanges(): Promise<boolean> {
  const options = {
    type: 'warning' as const,
    title: mainText('unsavedChangesTitle'),
    message: mainText('unsavedChangesMessage'),
    buttons: [mainText('closeWithoutSaving'), mainText('keepEditing')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }
  const result = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options)
  return result.response === 0
}

async function drainTerminalSessions(): Promise<void> {
  await shutdownTerminalSessions()
  // The daemon outlives the app. Left running, it would block the Windows
  // installer and keep the previous version's code on every platform.
  if (!isUpdateInstallPending()) return
  try {
    await stopTerminalDaemonForUpdate()
  } catch (error) {
    console.error('[main] unable to stop the terminal daemon before the update:', error)
  }
}

async function confirmUpdateInstall(): Promise<boolean> {
  const count = countRunningTerminalSessions()
  if (count === 0) return true

  const options = {
    title: mainText('installUpdateTitle'),
    message: count === 1
      ? mainText('installUpdateOneTerminal')
      : mainText('installUpdateManyTerminals', { count }),
    detail: mainText('installUpdateDetail'),
    buttons: [mainText('installUpdate'), mainText('later')],
  }
  const messageOptions = { ...options, type: 'warning' as const, defaultId: 0, cancelId: 1, noLink: true }
  const result = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, messageOptions)
    : await dialog.showMessageBox(messageOptions)
  return result.response === 0
}

async function prepareApplicationClose(): Promise<boolean> {
  if (closePreparationApproved) return true
  if (closePreparationInFlight) return closePreparationInFlight

  closePreparationInFlight = (async () => {
    const bridge = closePreparationBridge
    if (!bridge) {
      await drainTerminalSessions()
      closePreparationApproved = true
      return true
    }

    let discardUnsavedChanges = false
    const result = await coordinateWindowClose({
      flushRenderers: () => bridge.requestAll('flush', CLOSE_PREPARATION_TIMEOUT_MS, { discardUnsavedChanges }),
      persistPrimary: () => bridge.requestPrimary('persist', CLOSE_PREPARATION_TIMEOUT_MS),
      drainTerminals: drainTerminalSessions,
      promptFailure: async ({ phase, error }) => {
        if (!(error instanceof Error) || error.message !== UNSAVED_CHANGES_ERROR) {
          return promptClosePreparationFailure(phase, error)
        }
        // Retrying, instead of discarding, still saves everything else before closing.
        discardUnsavedChanges = await confirmCloseWithUnsavedChanges()
        return discardUnsavedChanges ? 'retry' : 'cancel'
      },
      timeoutMs: CLOSE_PREPARATION_TIMEOUT_MS,
    })
    closePreparationApproved = result === 'proceed'
    return closePreparationApproved
  })().finally(() => {
    closePreparationInFlight = null
  })

  return closePreparationInFlight
}

async function requestApplicationQuit(): Promise<void> {
  if (!await prepareApplicationClose()) return
  app.quit()
}

// A flash marks one window, so focusing a detached tile must also clear the main one.
app.on('browser-window-focus', () => clearAllWindowAttention())

app.on('before-quit', (event) => {
  if (closePreparationApproved) {
    dismissAgentAlertNotificationsOnQuit()
    stopTerminalProcessActivityMonitor()
    void modPanelBridge.close()
    routineScheduler.stop()
    closeWork()
    void botBridge.close().catch(() => undefined)
    void flushAgentHistoryIndex().catch(() => undefined)
    return
  }
  event.preventDefault()
  void requestApplicationQuit()
})

async function createWindow(): Promise<BrowserWindow> {
  const windowState = await loadWindowState(WINDOW_STATE_PATH)
  const storedSettings = await loadStoredUserSettings()
  setWindowBackgroundMaterial(storedSettings?.windowBackgroundMaterial ?? 'none', true)
  const materialOptions = getWindowMaterialOptions()

  // electron-vite outputs .mjs for preload; try .mjs first, fallback to .js
  const preloadPath = join(__dirname, '../preload/index.mjs')
  const finalPreload = existsSync(preloadPath) ? preloadPath : join(__dirname, '../preload/index.js')
  console.log('[main] Preload path:', finalPreload, '| exists:', existsSync(finalPreload))

  const win = new BrowserWindow({
    title: appDisplayName,
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    show: false,
    ...materialOptions,
    icon: appIconPath,
    ...(supportsTitleBarOverlay
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: materialOptions.backgroundMaterial || materialOptions.transparent
            ? { ...titleBarOverlay, color: '#00000000' }
            : titleBarOverlay,
        }
      : {}),
    webPreferences: {
      preload: finalPreload,
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  })

  win.on('ready-to-show', () => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    if (windowState.maximized) win.maximize()
    win.show()
  })
  win.on('maximize', () => {
    void saveWindowState(WINDOW_STATE_PATH, { maximized: true })
  })
  win.on('unmaximize', () => {
    void saveWindowState(WINDOW_STATE_PATH, { maximized: false })
  })
  win.on('close', (event) => {
    if (closePreparationApproved) return
    event.preventDefault()
    void requestApplicationQuit()
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  win.webContents.once('did-finish-load', () => {
    win.setTitle(appDisplayName)
    scheduleStartupUpdateCheck()
  })

  // Debug: log load errors
  win.webContents.on('did-fail-load', (_event, code, desc, url) => {
    console.error('[main] did-fail-load:', code, desc, url)
  })
  win.webContents.on('console-message', (_event, _level, message) => {
    if (message.includes(REACT_DEVTOOLS_HINT)) return
    console.log('[renderer]', message)
  })

  return win
}

app.whenReady().then(async () => {
  app.setName(appDisplayName)

  // Ensure app dirs
  await initWorkspaces()
  await loadStoredUserSettings()

  const agentUsageService = new AgentUsageService({
    getConfiguredProviders: async () => getEnabledAgentProviders(),
    providerReaders: {
      claude: async () => {
        const payload = await readClaudeUsageStatusLinePayload()
        if (!payload) return null
        return {
          status: 'available',
          windows: [
            ...(payload.fiveHour ? [{ kind: 'fiveHour', usedPercent: payload.fiveHour.usedPercentage, resetsAt: payload.fiveHour.resetsAt }] : []),
            ...(payload.sevenDay ? [{ kind: 'weekly', usedPercent: payload.sevenDay.usedPercentage, resetsAt: payload.sevenDay.resetsAt }] : []),
          ],
        }
      },
    },
  })
  const agentUsageIndex = new AgentUsageIndex()
  void agentUsageService.start().catch(() => undefined)

  // Detect available shells
  initShellProfiles()

  // Register all IPC handlers
  registerWorkspaceIPC({ beforeDelete: destroyWorkspaceTerminalSessions })
  configureAgentHistoryIndex(join(YIRA_HOME, 'history-index.json'))
  registerAgentsIPC({
    usageService: agentUsageService,
    usageIndex: agentUsageIndex,
    enabledProviders: async () => getEnabledAgentProviders(),
    enabledUsageSources: async () => getEnabledAgentUsageSources(),
    worktreesDirectory: async () => getWorktreesDirectory(),
    workspaces: getWorkspaceRootFolders,
    hasFixedEnvironments: (workspaceId, tileId) => workStore?.getSession(workspaceId, tileId) != null,
  })
  registerBotsIPC()
  registerRoutinesIPC()
  registerBotTools()
  registerWork()
  setRoutineRunHandler((id) => routineScheduler.runRoutine(id, 'manual'))
  routineScheduler.start()
  void botBridge.start().catch((error) => {
    console.warn('[main] bot bridge failed:', error instanceof Error ? error.message : String(error))
  })
  registerCanvasIPC()
  registerModPanelsIPC(modPanelBridge)
  void modPanelBridge.start().catch((error) => {
    console.warn('[main] mod panel bridge failed:', error instanceof Error ? error.message : String(error))
  })
  registerTerminalIPC(() => mainWindow)
  registerScriptsIPC()
  void hydrateTerminalSessions().catch((error) => {
    console.warn('[main] terminal session hydration failed:', error instanceof Error ? error.message : String(error))
  })
  registerSettingsIPC({ onSave: () => {
    void agentUsageService.refresh()
  } })
  registerNotesIPC()
  registerEnvironmentsIPC()
  registerFilesIPC()
  registerGitIPC()
  registerNotificationIPC(() => mainWindow)
  closePreparationBridge = registerWindowIPC(() => mainWindow)
  registerFloatingTilesIPC(() => mainWindow, () => closePreparationApproved)
  registerUpdateIPC({ confirmInstall: confirmUpdateInstall, prepareToClose: prepareApplicationClose })

  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    const externalUrl = normalizeExternalUrl(url)
    if (!externalUrl) throw new Error('Only http, https, and mailto links can be opened externally.')
    await shell.openExternal(externalUrl)
  })

  ipcMain.handle('clipboard:readText', () => clipboard.readText())
  // Terminal agents such as Claude Code and Codex attach images pasted as file paths.
  ipcMain.handle('clipboard:saveImageToTempFile', async () => {
    const item = (await clipboard.read()).find((entry) => entry.types.includes('image/png'))
    if (!item) return null
    const image = await item.getType('image/png') as Blob
    const directory = join(app.getPath('temp'), 'yira-clipboard')
    await mkdir(directory, { recursive: true })
    const filePath = join(directory, `clipboard-${Date.now()}.png`)
    await writeFile(filePath, Buffer.from(await image.arrayBuffer()))
    return filePath
  })
  ipcMain.handle('clipboard:writeText', async (_event, text: string) => {
    await clipboard.writeText(text)
  })
  ipcMain.handle('clipboard:writeRich', async (_event, data: unknown) => {
    const payload = data && typeof data === 'object' ? data as { text?: unknown; html?: unknown } : {}
    const text = typeof payload.text === 'string' ? payload.text : ''
    const html = typeof payload.html === 'string' ? payload.html : ''

    if (!text.trim() && !html.trim()) return
    const entries: Record<string, string> = { 'text/plain': text }
    if (html) entries['text/html'] = html
    await clipboard.write([new ClipboardItem(entries)])
  })

  // Suppress Electron's native menu bar so Alt cannot reveal it on Windows.
  Menu.setApplicationMenu(null)

  mainWindow = await createWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow().then((window) => {
        mainWindow = window
        window.on('closed', () => {
          if (mainWindow === window) mainWindow = null
        })
      })
    }
  })
})

app.on('window-all-closed', () => {
  app.quit()
})
