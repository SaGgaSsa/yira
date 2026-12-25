import React, { Suspense, useEffect, useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Canvas, getCanvasMethods } from './components/Canvas'
import type { TileCreationSelectorProps } from './components/TileCreationSelector'
import { TopBar } from './components/TopBar'
import { WorkspaceSidebar } from './components/WorkspaceSidebar'
import { WorkspacePanel } from './components/WorkspacePanel'
import type { SettingsSectionId } from './components/SettingsPanel'
import { ContextMenu, type MenuItem } from './components/ContextMenu'
import { UpdateBanner } from './components/UpdateBanner'
import { FloatingTileWindow } from './components/FloatingTileWindow'
import { TerminalRuntimeProvider, useTerminalRuntimeApi } from './components/TerminalRuntimeProvider'
import { AgentTextSendContextProvider } from './components/AgentTextSendContext'
import { AppDialogHost, cancelAppDialog, requestConfirm } from './components/AppDialogHost'
import { ZenSummaryDialog } from './components/ZenSummaryDialog'
import { WorkspaceDialog, type WorkspaceDialogRequest, type WorkspaceDialogValue } from './components/WorkspaceDialog'
import { SplitDropOverlay } from './components/SplitDropOverlay'
import { WorkspaceHome } from './components/WorkspaceHome'
import { useTerminalProcessActivity } from './hooks/useTerminalProcessActivity'
import { resolveActivationFocusTarget } from './utils/workspaceActivity'
import type { TileEditorRequest, TileEditorValue } from './components/TileEditorDialog'
import { useCanvasStore } from './store/canvasStore'
import { useSettingsStore } from './store/settingsStore'
import { useCanvasActions } from './hooks/useCanvasActions'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useAgentsView } from './hooks/useAgentsView'
import { useAgentSessionSnapshot } from './hooks/useAgentSessionSnapshot'
import { useAgentSessionTiles } from './hooks/useAgentSessionTiles'
import { useBots } from '@/hooks/useBots'
import { BotCallConfirmHost } from './components/BotCallConfirmHost'
import { useTheme } from './hooks/useTheme'
import { useAgentUsage } from './hooks/useAgentUsage'
import { useWindowTitle } from './hooks/useWindowTitle'
import { useZenEffects } from './hooks/useZenEffects'
import { useFloatingWindows } from './hooks/useFloatingWindows'
import { useAgentAlerts } from './hooks/useAgentAlerts'
import { useBoard } from './hooks/useBoard'
import { useTileCreationPickers } from './hooks/useTileCreationPickers'
import { useCommandPaletteActions, usePaletteScripts } from './hooks/useCommandPaletteActions'
import { useAgentSessionActions, useCloseAgentSession } from './hooks/useAgentSessionActions'
import { useFontSize } from './hooks/useFontSize'
import { useSidePanelWidth } from './hooks/useSidePanelWidth'
import { useSidebarWorkspaceOrder } from './hooks/useSidebarWorkspaceOrder'
import { useWindowWidth } from './hooks/useWindowWidth'
import { resolveSidebarCollapsedForActivity } from './utils/emptyWorkspaceView'
import { resolveMainView, resolvePanelLayout } from './utils/layoutState'
import { isAgentListFocused } from './utils/agentListFocus'
import { isShortcutCaptureTarget, matchesShortcut } from './utils/shortcutResolver'
import { useUpdateStore } from './store/updateStore'
import { useZenStore } from './store/zenStore'
import {
  GRID_MAX_TILES,
  getDefaultTileSize,
  type AgentActiveSession,
  type AgentSessionCreateResult,
  type AgentSessionHistoryItem,
  type FileSearchEntry,
  type FileTileOpenOptions,
  type TileState,
  type CanvasState,
  type GridWorkspaceState,
  type Workspace,
  type WorkspaceConfig,
  type WorkspaceMetadata,
  type ViewMode,
  type SplitPanelId,
  type WorkspaceManagementEntry,
  type WorkspaceType,
} from '@shared/types'
import { createDefaultAgentProvidersConfig } from '@shared/workspaceConfig'
import { createEmptyGridWorkspaceState, normalizeGridWorkspaceState } from '@shared/gridWorkspaceState'
import {
  reconcileCanvasStateWithSharedTiles,
  reconcileGridStateWithSharedTiles,
} from '@shared/workspaceTypeSwitch'
import { isAgentSessionTile } from './utils/agentSessionTiles'
import { AgentSessionTileContext } from './components/AgentSessionTileContext'
import { getAgentSessionSurface, selectRestoredAgentSessions } from './utils/activityPalette'
import { sanitizeAgentCwd } from './utils/agentPanel'
import { getAttachedTiles, isTileDetached } from '@shared/floatingTiles'
import { refreshGridTileContent } from './utils/gridTileRefresh'
import { areSplitViewStatesEqual, canDropTileInSplit, normalizeSplitViewForTiles, placeTileBeside, placeTilesSideBySide, showTileInSplitPanel, toggleSplitOrientation } from './utils/splitViewState'
import { createCanvasSnapshot, createEmptyCanvasState, createGridSnapshot } from './utils/workspaceSnapshot'
import { getVisibleActiveTileId } from './utils/windowTitle'
import { getAgentSessionTitles } from './utils/terminalDisplayTitle'
import { resolveViewModeTransition } from './utils/viewModeTransition'
import {
  resolveSidebarCollapsedAfterWorkspaceViewChange,
  shouldKeepSidebarOpenForWorkspace,
  shouldHideWorkspacePanelForView,
} from './utils/emptyWorkspaceView'
import { normalizeCanvasStateForJson } from './utils/canvasStateNormalization'
import {
  sumTerminalAttentionCounts,
} from './utils/workspaceAttention'
import { getTileTypeLabel } from './components/TileContent'
import { resolveWorkspaceFocusTarget } from './utils/workspaceFocus'
import { mergeWorkspaceSelectionResult } from './utils/workspaceSelectionActions'
import { getWorkspaceSidebarOrder } from './utils/workspaceOrdering'
import {
  getActiveSidebarWorkspaces,
} from './utils/workspaceSidebarSections'
import { getInitialWorkspaceDialogCopy, getWorkspaceDialogCopy } from './utils/workspaceDialogCopy'
import { buildTileConfigurationMenuItems } from './components/tileConfigurationMenu'
import { createFileTileOpenRequestTracker, deriveFileTileTitle, planFileTileOpen } from './utils/fileTileLifecycle'
import { planFileTileClosures, planFileTileRenames } from './utils/fileTileRename'
import { isImageFilePath } from './utils/fileImage'
import { windowBufferRegistry } from './utils/windowBufferRegistry'
import {
  destroyRemovedWorkspaceRuntimes,
  destroyTerminalRuntime,
  pruneWorkspaceTerminalRuntimes,
} from './utils/terminalRuntimeCleanup'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'

const BoardView = React.lazy(() => import('./components/BoardView').then((module) => ({ default: module.BoardView })))
const GridView = React.lazy(() => import('./components/GridView').then((module) => ({ default: module.GridView })))
const SplitviewPanel = React.lazy(() => import('./components/SplitviewPanel').then((module) => ({ default: module.SplitviewPanel })))
const WorkspaceActivityScreen = React.lazy(() => import('./components/WorkspaceActivityView').then((module) => ({ default: module.WorkspaceActivityScreen })))
const CommandPalette = React.lazy(() => import('./components/CommandPalette').then((module) => ({ default: module.CommandPalette })))
const AgentSessionDialog = React.lazy(() => import('./components/AgentSessionDialog').then((module) => ({ default: module.AgentSessionDialog })))
const SettingsPanel = React.lazy(() => import('./components/SettingsPanel').then((module) => ({ default: module.SettingsPanel })))
const RawJsonEditor = React.lazy(() => import('./components/RawJsonEditor').then((module) => ({ default: module.RawJsonEditor })))
const WorkspaceManagementDialog = React.lazy(() => import('./components/WorkspaceManagementDialog').then((module) => ({ default: module.WorkspaceManagementDialog })))
const TileEditorDialog = React.lazy(() => import('./components/TileEditorDialog').then((module) => ({ default: module.TileEditorDialog })))

// Factories, so every reset and dialog gets its own objects.
function createEmptyWorkspaceConfig(): WorkspaceConfig {
  return {
    type: 'canvas',
    workspacePanelOpen: true,
    sourceControlViewMode: 'list',
    sourceControlRepositoryPaths: [],
    agentProviders: createDefaultAgentProvidersConfig(),
  }
}

function createEmptyWorkspaceDialogValue(
  extra: Pick<WorkspaceDialogValue, 'customScripts'> = {},
): WorkspaceDialogValue {
  return {
    type: 'canvas',
    name: '',
    rootFolderPath: '',
    initialCommand: '',
    terminalHistoryEnabled: true,
    remoteTerminal: { host: '', user: '' },
    agentProvider: undefined,
    agentProviders: createDefaultAgentProvidersConfig(),
    sourceControlRepositoryPaths: [],
    ...extra,
  }
}

type TileEditorState = {
  tileId: string
  request: TileEditorRequest
} | null

type WorkspaceEditorState =
  | {
      mode: 'create'
      request: WorkspaceDialogRequest
    }
  | {
      mode: 'edit'
      workspaceId: string
      request: WorkspaceDialogRequest
    }
  | null

type WorkspaceActivationOptions = {
  persistCurrent?: boolean
  updateMain?: boolean
  activationMode?: 'focus-last'
}

// Lazy dialogs must mount on their first open but stay mounted afterwards to keep their state.
function useHasBeenOpen(open: boolean): boolean {
  const [hasOpened, setHasOpened] = useState(open)
  if (open && !hasOpened) setHasOpened(true)
  return hasOpened
}

// The process activity source drops its snapshot with the last subscriber; this one keeps it without re-rendering App.
function TerminalProcessActivitySubscription(): null {
  useTerminalProcessActivity()
  return null
}

function AppContent(): React.ReactElement {
  const windowWidth = useWindowWidth()
  const [sidePanelWidth] = useSidePanelWidth()
  const {
    registry,
    updateWorkspaceAttentionCount,
    clearWorkspaceAttentionCount,
    pruneWorkspaceAttentionCounts,
    clearAllWorkspaceAttentionCounts,
  } = useTerminalRuntimeApi()
  const { t } = useTranslation()
  // Keep startup copy stable: this effect must stay mount-only to avoid reloading persisted workspace state on language changes.
  const startupFirstWorkspaceDialogCopyRef = useRef(getInitialWorkspaceDialogCopy(t))

  // Settings
  useTheme()
  useFontSize()
  const initializeUpdates = useUpdateStore((s) => s.initialize)
  const agentSettings = useSettingsStore((s) => s.agents)
  const shortcuts = useSettingsStore((s) => s.shortcuts)
  const newAgentSessionShortcut = useSettingsStore((s) => s.shortcuts.newAgentSession)
  const openHomeShortcut = useSettingsStore((s) => s.shortcuts.openHome)
  const terminalAttentionEnabled = useSettingsStore((s) => s.terminal.attentionEnabled)
  const terminalReadingMode = useSettingsStore((s) => s.terminal.readingMode)
  const setTerminalReadingMode = useSettingsStore((s) => s.setTerminalReadingMode)
  const tileCreationAvailability = useSettingsStore((s) => s.tiles.creationAvailability)

  // Canvas state
  const tiles = useCanvasStore((s) => s.tiles)
  const viewportZoom = useCanvasStore((s) => s.viewport.zoom)
  const nextZIndex = useCanvasStore((s) => s.nextZIndex)
  const focusedTileId = useCanvasStore((s) => s.focusedTileId)
  const selectedTileIds = useCanvasStore((s) => s.selectedTileIds)
  const viewMode = useCanvasStore((s) => s.viewMode)
  const fullviewActiveTileId = useCanvasStore((s) => s.fullviewActiveTileId)
  const boardVisible = useCanvasStore((s) => s.boardVisible)
  const splitViewState = useCanvasStore((s) => s.splitViewState)
  const gridViewState = useCanvasStore((s) => s.gridViewState)
  const terminalAttention = useCanvasStore((s) => s.terminalAttention)
  const activeWorkspaceId = useCanvasStore((s) => s.activeWorkspaceId)
  const activeWorkspaceName = useCanvasStore((s) => s.activeWorkspaceName)
  const activeWorkspaceConfig = useCanvasStore((s) => s.activeWorkspaceConfig)
  const availableProfiles = useCanvasStore((s) => s.availableProfiles)
  const setViewport = useCanvasStore((s) => s.setViewport)
  const restoreState = useCanvasStore((s) => s.restoreState)
  const updateTile = useCanvasStore((s) => s.updateTile)
  const focusTile = useCanvasStore((s) => s.focusTile)
  const selectTiles = useCanvasStore((s) => s.selectTiles)
  const setWorkspace = useCanvasStore((s) => s.setWorkspace)
  const restoreWorkspaceState = useCanvasStore((s) => s.restoreWorkspaceState)
  const restoreGridWorkspaceState = useCanvasStore((s) => s.restoreGridWorkspaceState)
  const setProfiles = useCanvasStore((s) => s.setProfiles)
  const detachTileToFloating = useCanvasStore((s) => s.detachTileToFloating)
  const setViewMode = useCanvasStore((s) => s.setViewMode)
  const setFullviewActiveTileId = useCanvasStore((s) => s.setFullviewActiveTileId)
  const setSplitViewState = useCanvasStore((s) => s.setSplitViewState)
  const setGridViewState = useCanvasStore((s) => s.setGridViewState)
  const setSplitPanelActiveTile = useCanvasStore((s) => s.setSplitPanelActiveTile)
  const setSplitFocusedPanel = useCanvasStore((s) => s.setSplitFocusedPanel)
  const clearTerminalTitle = useCanvasStore((s) => s.clearTerminalTitle)
  const clearAllTerminalAttention = useCanvasStore((s) => s.clearAllTerminalAttention)
  const activeWorkspaceType: WorkspaceType = activeWorkspaceConfig.type
  const [sessionActiveWorkspaceIds, setSessionActiveWorkspaceIds] = useState<Set<string>>(new Set())
  const agentsView = useAgentsView({
    workspaceId: activeWorkspaceId,
    workspaceConfig: activeWorkspaceConfig,
    agents: agentSettings,
    newSessionShortcut: newAgentSessionShortcut,
    // With no active workspace only the home screen exists, so the shortcut does nothing.
    newSessionShortcutEnabled: sessionActiveWorkspaceIds.size > 0,
  })
  // Read through a ref so activateWorkspace stays stable while sessions change;
  // a new identity would rerun the startup load and drop unsaved tiles.
  const agentSessionSnapshotRef = useRef(agentsView.snapshot)
  agentSessionSnapshotRef.current = agentsView.snapshot

  const agentUsage = useAgentUsage(activeWorkspaceConfig.agentProvider)
  const attachedTiles = useMemo(() => getAttachedTiles(tiles), [tiles])
  const shouldKeepSidebarOpen = shouldKeepSidebarOpenForWorkspace(attachedTiles)
  const sortedAttachedTiles = useMemo(
    () => attachedTiles.slice().sort((a, b) => b.zIndex - a.zIndex),
    [attachedTiles],
  )

  const closeAgentsSession = useCloseAgentSession(registry)

  const destroyTerminalRuntimeForTile = useCallback(async (target: TerminalSessionTarget): Promise<void> => {
    await destroyTerminalRuntime(registry, target, true, window.electron.terminal.destroyCurrent)
  }, [registry])

  // Canvas actions (extracted hook)
  const { addTerminal, addRemoteTerminal, duplicateTerminalTile, addNote, addBrowser, deleteTile: deleteCanvasTile, getSpawnPosition } = useCanvasActions({
    requestConfirm,
    destroyTerminalRuntime: destroyTerminalRuntimeForTile,
  })

  // UI state
  const [remoteSshAvailable, setRemoteSshAvailable] = useState(false)
  const [showWorkspaceManager, setShowWorkspaceManager] = useState(false)
  const hasOpenedWorkspaceManager = useHasBeenOpen(showWorkspaceManager)
  const [workspaceMetadata, setWorkspaceMetadata] = useState<WorkspaceMetadata[]>([])
  const [pendingWorkspaceDeactivationIds, setPendingWorkspaceDeactivationIds] = useState<Set<string>>(new Set())
  const {
    boardState,
    setBoardState,
    resetBoard,
    boardEnabled,
    boardReviewCount,
    boardReviewLabel,
    openBoard,
    closeBoard,
    pressBoardButton,
    handleCreateBoardTask,
    updateBoardTask,
    addBoardNote,
    deleteBacklogBoardTask,
    approveReviewBoardTask,
    rejectReviewBoardTask,
  } = useBoard()
  const [showSettings, setShowSettings] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('appearance')
  const hasOpenedSettings = useHasBeenOpen(showSettings)
  const [showJsonEditor, setShowJsonEditor] = useState(false)
  const hasOpenedJsonEditor = useHasBeenOpen(showJsonEditor)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [narrowOverride, setNarrowOverride] = useState({ sidebar: false, workspacePanel: false })
  const [activityOpen, setActivityOpen] = useState(false)
  const hasOpenedCommandPalette = useHasBeenOpen(agentsView.commandPaletteStep === 'palette')
  const hasOpenedAgentSessionDialog = useHasBeenOpen(agentsView.commandPaletteStep === 'new-session')
  const { bots } = useBots()
  const [homeOpen, setHomeOpen] = useState(true)
  const [expandedActiveWorkspaceIds, setExpandedActiveWorkspaceIds] = useState<Set<string>>(new Set())
  // Focus view also hides the workspace panel without changing its saved state.
  const [workspacePanelHiddenByFocus, setWorkspacePanelHiddenByFocus] = useState(false)
  const mainView = resolveMainView({
    hasWorkspace: Boolean(activeWorkspaceId),
    activityOpen,
    homeOpen,
  })
  const panelLayout = resolvePanelLayout({
    mainView,
    sidebarCollapsed,
    workspacePanelOpen: activeWorkspaceConfig.workspacePanelOpen,
    workspacePanelHiddenByFocus,
    focusViewActive: shouldHideWorkspacePanelForView(viewMode, shouldKeepSidebarOpen, terminalReadingMode),
    windowWidth,
    sidePanelWidth,
    narrowOverride,
  })
  const {
    sidebarHidden,
    sidebarHiddenByWidth,
    tilesHidden,
    workspacePanelSuppressed,
    workspacePanelVisible,
    workspacePanelShown,
    workspacePanelHiddenByWidth,
    narrowWindow,
    workspacePanelRevealedInFocus,
    workspacePanelRevealedInNarrowWindow,
  } = panelLayout
  useEffect(() => {
    if (narrowWindow) return
    setNarrowOverride((current) => current.sidebar || current.workspacePanel
      ? { sidebar: false, workspacePanel: false }
      : current)
  }, [narrowWindow])
  const toggleSidebar = useCallback(() => {
    if (sidebarHiddenByWidth) {
      setNarrowOverride((current) => current.sidebar ? current : { ...current, sidebar: true })
      return
    }
    setNarrowOverride((current) => current.sidebar ? { ...current, sidebar: false } : current)
    setSidebarCollapsed((collapsed) => !collapsed)
  }, [sidebarHiddenByWidth])
  // A session tile shows up only after the session snapshot reaches the renderer, so it is revealed then.
  const [pendingAgentSession, setPendingAgentSession] = useState<{ workspaceId: string; tileId: string; reveal: 'current-view' | 'focus' } | null>(null)
  const pendingAgentSessionSourceRef = useRef('')
  useEffect(() => {
    if (agentsView.sessionDialogOpen) setActivityOpen(false)
    if (activityOpen || agentsView.sessionDialogOpen) setHomeOpen(false)
  }, [activityOpen, agentsView.sessionDialogOpen])
  const paletteScripts = usePaletteScripts(activeWorkspaceId, agentsView.commandPaletteStep)
  const sidebarBeforeActivityRef = useRef(false)
  const previousActivityOpenRef = useRef(false)
  const [workspaceEditor, setWorkspaceEditor] = useState<WorkspaceEditorState>(null)
  const [tileEditor, setTileEditor] = useState<TileEditorState>(null)
  const hasOpenedTileEditor = useHasBeenOpen(tileEditor !== null)
  const [tileRefreshKeys, setTileRefreshKeys] = useState<Record<string, number>>({})
  const [tileMenu, setTileMenu] = useState<{ tileId: string; x: number; y: number; fromSidebar?: boolean } | null>(null)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const workspaceTransitionRef = useRef(0)
  const previousSidebarWorkspaceIdRef = useRef(activeWorkspaceId)
  const skipNextAutosaveRef = useRef(false)
  const prevZoomRef = useRef(1)
  const fileTileOpenRequestsRef = useRef(createFileTileOpenRequestTracker())

  useEffect(() => {
    const wasOpen = previousActivityOpenRef.current
    if (activityOpen && !wasOpen) sidebarBeforeActivityRef.current = sidebarCollapsed
    const resolved = resolveSidebarCollapsedForActivity(wasOpen, activityOpen, sidebarCollapsed, sidebarBeforeActivityRef.current)
    previousActivityOpenRef.current = activityOpen
    if (resolved.collapsed !== sidebarCollapsed) setSidebarCollapsed(resolved.collapsed)
  }, [activityOpen])

  const deleteTile = useCallback(async (tileId: string): Promise<boolean> => {
    const state = useCanvasStore.getState()
    const tile = state.tiles.find((entry) => entry.id === tileId)
    // Closing a temporary session ends its agent; the tile leaves once the session is gone.
    if (tile && isAgentSessionTile(tile)) {
      const session = agentSessionSnapshotRef.current.sessions.find((entry) => entry.tileId === tileId)
      if (session) return closeAgentsSession(session)
      state.removeTile(tileId)
      return true
    }
    const isGridWorkspace = state.activeWorkspaceConfig.type === 'grid'
    const deleted = await deleteCanvasTile(tileId)
    if (!deleted || !isGridWorkspace) return deleted

    setTileRefreshKeys((current) => refreshGridTileContent(current, useCanvasStore.getState().tiles))
    return true
  }, [closeAgentsSession, deleteCanvasTile])

  useAgentSessionTiles({
    workspaceId: activeWorkspaceId,
    sessions: agentsView.sessions,
    placeTile: getSpawnPosition,
  })

  useEffect(() => {
    if (terminalAttentionEnabled) return
    clearAllTerminalAttention()
  }, [clearAllTerminalAttention, terminalAttentionEnabled])

  useEffect(() => {
    const previousWorkspaceId = previousSidebarWorkspaceIdRef.current
    previousSidebarWorkspaceIdRef.current = activeWorkspaceId
    // Moving through the agent list opens sessions in Focus; hiding the list would end the movement.
    if (isAgentListFocused()) return
    setSidebarCollapsed((currentCollapsed) => resolveSidebarCollapsedAfterWorkspaceViewChange(
      currentCollapsed,
      previousWorkspaceId,
      activeWorkspaceId,
      viewMode,
      shouldKeepSidebarOpen,
      terminalReadingMode,
    ))
  }, [activeWorkspaceId, shouldKeepSidebarOpen, terminalReadingMode, viewMode])

  // Dropping a tile from Focus into Split keeps the right panel as it was on screen.
  const keepWorkspacePanelOnViewChangeRef = useRef(false)
  useEffect(() => {
    if (keepWorkspacePanelOnViewChangeRef.current) {
      keepWorkspacePanelOnViewChangeRef.current = false
      return
    }
    setWorkspacePanelHiddenByFocus(shouldHideWorkspacePanelForView(viewMode, shouldKeepSidebarOpen, terminalReadingMode))
  }, [activeWorkspaceId, shouldKeepSidebarOpen, terminalReadingMode, viewMode])

  useEffect(() => {
    void initializeUpdates()
  }, [initializeUpdates])

  const agentTitles = useMemo(
    () => getAgentSessionTitles(agentsView.snapshot.sessions, activeWorkspaceId),
    [activeWorkspaceId, agentsView.snapshot.sessions],
  )
  const focusedAgentTileId = useMemo(() => {
    if (activityOpen) return null
    return getVisibleActiveTileId({ tiles, viewMode, focusedTileId, fullviewActiveTileId, splitViewState })
  }, [activityOpen, focusedTileId, fullviewActiveTileId, splitViewState, tiles, viewMode])

  useWindowTitle(agentTitles)

  const zenSummary = useZenStore((state) => state.summary)
  useZenEffects()

  const currentCanvasState = useMemo(
    () => showJsonEditor && activeWorkspaceType === 'canvas'
      ? createCanvasSnapshot({
          tiles,
          viewport: useCanvasStore.getState().viewport,
          nextZIndex,
          focusedTileId,
          viewMode,
          fullviewActiveTileId,
          boardVisible,
          splitViewState,
        })
      : null,
    [activeWorkspaceType, boardVisible, focusedTileId, fullviewActiveTileId, nextZIndex, showJsonEditor, splitViewState, tiles, viewMode],
  )
  const currentGridState = useMemo(
    () => showJsonEditor && activeWorkspaceType === 'grid'
      ? createGridSnapshot({
          tiles,
          nextZIndex,
          focusedTileId,
          viewMode,
          fullviewActiveTileId,
          boardVisible,
          gridViewState,
          splitViewState,
        })
      : null,
    [activeWorkspaceType, boardVisible, focusedTileId, fullviewActiveTileId, gridViewState, nextZIndex, showJsonEditor, splitViewState, tiles, viewMode],
  )

  const refreshWorkspaceMetadata = useCallback(async (): Promise<WorkspaceMetadata[]> => {
    const list = await window.electron.workspace.list()
    setWorkspaceMetadata(list)
    return list
  }, [])

  const saveToDisk = useCallback(
    async (workspaceId: string, workspaceType: WorkspaceType = useCanvasStore.getState().activeWorkspaceConfig.type) => {
      const stateSnapshot = useCanvasStore.getState()
      const state = workspaceType === 'grid'
        ? createGridSnapshot(stateSnapshot)
        : createCanvasSnapshot(stateSnapshot)

      await window.electron.canvas.save(workspaceId, state, workspaceType)
    },
    [],
  )

  const clearAutosave = useCallback((): boolean => {
    if (!autosaveTimerRef.current) return false

    clearTimeout(autosaveTimerRef.current)
    autosaveTimerRef.current = null
    return true
  }, [])

  // Leaves the store without a workspace. The skip flag must be set before the store changes.
  const resetWorkspaceStore = useCallback(() => {
    skipNextAutosaveRef.current = true
    setWorkspace('', '', createEmptyWorkspaceConfig())
    restoreState(createEmptyCanvasState())
  }, [restoreState, setWorkspace])

  const markWorkspaceSessionActive = useCallback((workspaceId: string) => {
    setSessionActiveWorkspaceIds((current) => {
      if (current.has(workspaceId)) return current

      const next = new Set(current)
      next.add(workspaceId)
      return next
    })
  }, [])

  const liveAgentSessions = useAgentSessionSnapshot().sessions
  const appLoadedAtRef = useRef(Date.now())
  const restoredAgentSessionIdsRef = useRef(new Set<string>())
  useEffect(() => {
    // The daemon hydrates sessions gradually, so keep checking each snapshot.
    const workspaceIds = new Set(workspaceMetadata.map((workspace) => workspace.id))
    const restored = selectRestoredAgentSessions(
      liveAgentSessions,
      appLoadedAtRef.current,
      workspaceIds,
      restoredAgentSessionIdsRef.current,
    )
    for (const session of restored) {
      restoredAgentSessionIdsRef.current.add(session.sessionId)
      markWorkspaceSessionActive(session.workspaceId)
    }
  }, [liveAgentSessions, markWorkspaceSessionActive, workspaceMetadata])

  const unmarkWorkspaceSessionActive = useCallback((workspaceId: string) => {
    setSessionActiveWorkspaceIds((current) => {
      if (!current.has(workspaceId)) return current

      const next = new Set(current)
      next.delete(workspaceId)
      return next
    })
  }, [])

  const pruneSessionActiveWorkspaceIds = useCallback((workspaceIds: readonly string[]) => {
    const remainingWorkspaceIds = new Set(workspaceIds)
    setSessionActiveWorkspaceIds((current) => {
      let changed = false
      const next = new Set<string>()

      for (const workspaceId of current) {
        if (remainingWorkspaceIds.has(workspaceId)) {
          next.add(workspaceId)
        } else {
          changed = true
        }
      }

      return changed ? next : current
    })
  }, [])

  useEffect(() => window.electron.window.onClosePreparationRequest(async ({ phase }) => {
    if (phase === 'flush') {
      await windowBufferRegistry.flush()
      return
    }

    await windowBufferRegistry.flush()
    clearAutosave()
    const state = useCanvasStore.getState()
    if (state.activeWorkspaceId) {
      await saveToDisk(state.activeWorkspaceId, state.activeWorkspaceConfig.type)
    }
  }), [clearAutosave, saveToDisk])

  const activateWorkspace = useCallback(async (
    workspace: Pick<Workspace, 'id' | 'name' | 'config'> | null,
    options?: WorkspaceActivationOptions,
  ) => {
    if (!workspace) return

    setHomeOpen(false)

    const transitionId = ++workspaceTransitionRef.current

    clearAutosave()

    const currentState = useCanvasStore.getState()
    const currentWorkspaceId = currentState.activeWorkspaceId
    if (options?.persistCurrent !== false && currentWorkspaceId && currentWorkspaceId !== workspace.id) {
      await saveToDisk(currentWorkspaceId)
    }
    if (currentWorkspaceId && currentWorkspaceId !== workspace.id) {
      const outgoingAttentionCount = sumTerminalAttentionCounts(currentState.terminalAttention)
      updateWorkspaceAttentionCount(currentWorkspaceId, outgoingAttentionCount)
      await window.electron.floating.closeWorkspace(currentWorkspaceId)
    }

    // Canvas/Grid and Board state are active-workspace-only data. The workspace list stays metadata-only.
    const workspaceType = workspace.config.type
    const [state, board] = await Promise.all([
      window.electron.canvas.load(workspace.id, workspaceType),
      window.electron.board.load(workspace.id),
    ])
    if (transitionId !== workspaceTransitionRef.current) return

    const rememberedTileId = state
      ? (state as CanvasState | GridWorkspaceState).fullviewActiveTileId
      : null

    if (options?.updateMain !== false) {
      await window.electron.workspace.setActive(workspace.id)
      if (transitionId !== workspaceTransitionRef.current) return
    }

    const restoredState = workspaceType === 'grid'
      ? normalizeGridWorkspaceState((state as GridWorkspaceState | null) ?? createEmptyGridWorkspaceState())
      : normalizeCanvasStateForJson((state as CanvasState | null) ?? createEmptyCanvasState())
    if (state && JSON.stringify(state) !== JSON.stringify(restoredState)) {
      await window.electron.canvas.save(workspace.id, restoredState, workspaceType)
      if (transitionId !== workspaceTransitionRef.current) return
    }

    // Changes made while the next workspace was loading are still waiting for the debounce.
    if (clearAutosave()) {
      if (options?.persistCurrent !== false && currentWorkspaceId && currentWorkspaceId !== workspace.id
        && useCanvasStore.getState().activeWorkspaceId === currentWorkspaceId) {
        void saveToDisk(currentWorkspaceId)
      }
    }

    skipNextAutosaveRef.current = true
    setBoardState(board)
    if (workspaceType === 'grid') {
      restoreGridWorkspaceState(workspace.id, workspace.name, workspace.config, restoredState as GridWorkspaceState)
    } else {
      restoreWorkspaceState(workspace.id, workspace.name, workspace.config, restoredState as CanvasState)
    }

    markWorkspaceSessionActive(workspace.id)
    setExpandedActiveWorkspaceIds((current) => {
      if (current.has(workspace.id)) return current

      const next = new Set(current)
      next.add(workspace.id)
      return next
    })
    const retainedAgentSessionTiles = agentSessionSnapshotRef.current.sessions
      .filter((session) => session.workspaceId === workspace.id && session.surface === 'agents-view')
      .map((session) => ({ id: session.tileId, type: 'terminal' as const }))
    // Keep non-tile sessions attached to the registry when pruning workspace tile runtimes.
    const pendingWorkspaceSessionTiles = registry.listTargets()
      .filter((target) => target.workspaceId === workspace.id
        && (target.tileId.startsWith('agent-') || target.tileId.startsWith('script-')))
      .map((target) => ({ id: target.tileId, type: 'terminal' as const }))
    await pruneWorkspaceTerminalRuntimes(registry, workspace.id, [
      ...restoredState.tiles,
      ...retainedAgentSessionTiles,
      ...pendingWorkspaceSessionTiles,
    ])
    if (transitionId !== workspaceTransitionRef.current) return

    if (options?.activationMode === 'focus-last') {
      const focusTarget = resolveWorkspaceFocusTarget(restoredState.tiles, rememberedTileId)
      if (focusTarget) {
        focusTile(focusTarget)
        selectTiles([focusTarget])
        setFullviewActiveTileId(focusTarget)
        setViewMode('fullview')
      }
    }

    clearWorkspaceAttentionCount(workspace.id)
  }, [clearAutosave, clearWorkspaceAttentionCount, focusTile, markWorkspaceSessionActive, registry, restoreGridWorkspaceState, restoreWorkspaceState, saveToDisk, selectTiles, setFullviewActiveTileId, setViewMode, updateWorkspaceAttentionCount])

  const recordWorkspaceSelection = useCallback((workspaceId: string) => {
    void window.electron.workspace.recordSelection(workspaceId)
      .then((updatedWorkspace) => {
        if (!updatedWorkspace || updatedWorkspace.id !== workspaceId) return
        setWorkspaceMetadata((current) => mergeWorkspaceSelectionResult(current, updatedWorkspace, 'lastSelectedAt'))
      })
      .catch((error) => {
        console.error('[App] Failed to record workspace selection:', error)
      })
  }, [])

  const resetFloatingRestore = useFloatingWindows()

  // Load workspaces on mount
  useEffect(() => {
    console.log('[App] Loading workspaces and shell profiles...')
    refreshWorkspaceMetadata().then((list) => {
      console.log('[App] Workspaces:', list)

      resetWorkspaceStore()
      resetBoard()
      setHomeOpen(true)

      if (list.length > 0) return

      const dialogCopy = startupFirstWorkspaceDialogCopyRef.current
      setWorkspaceEditor({
        mode: 'create',
        request: {
          title: dialogCopy.title,
          eyebrow: dialogCopy.eyebrow,
          confirmLabel: dialogCopy.confirmLabel,
          canCancel: false,
          typeEditable: true,
          value: createEmptyWorkspaceDialogValue({ customScripts: [] }),
        },
      })
    }).catch((err) => console.error('[App] Error loading workspaces:', err))
    window.electron.shellProfiles.list().then((profiles) => {
      console.log('[App] Shell profiles:', profiles)
      setProfiles(profiles.map((p) => ({ id: p.id, label: p.label, available: p.available })))
    }).catch((err) => console.error('[App] Error loading shell profiles:', err))
    window.electron.terminal.sshAvailable().then(setRemoteSshAvailable)
      .catch((err) => console.error('[App] Error checking SSH client:', err))
  }, [refreshWorkspaceMetadata, resetBoard, resetWorkspaceStore, setProfiles])

  const switchWorkspace = useCallback(
    (workspace: WorkspaceMetadata) => {
      setHomeOpen(false)
      recordWorkspaceSelection(workspace.id)
      if (workspace.id === activeWorkspaceId) return

      void activateWorkspace(workspace)
    },
    [activeWorkspaceId, activateWorkspace, recordWorkspaceSelection],
  )

  const switchWorkspaceType = useCallback(async (nextType: WorkspaceType, nextViewMode?: ViewMode) => {
    const state = useCanvasStore.getState()
    const workspaceId = state.activeWorkspaceId
    const currentType = state.activeWorkspaceConfig.type
    if (!workspaceId || currentType === nextType) return

    clearAutosave()

    // Session tiles come back from the running sessions once the new type is active.
    const sharedTiles = state.tiles
      .filter((tile) => !isAgentSessionTile(tile))
      .map((tile) => ({ ...tile }))
    await saveToDisk(workspaceId, currentType)
    const targetRawState = await window.electron.canvas.load(workspaceId, nextType)
    const updatedWorkspace = await window.electron.workspace.setType(workspaceId, nextType)
    if (!updatedWorkspace) return

    const restoredConfig = updatedWorkspace.config
    setWorkspaceMetadata((current) => current.map((workspace) => (
      workspace.id === updatedWorkspace.id
        ? { ...workspace, name: updatedWorkspace.name, config: updatedWorkspace.config }
        : workspace
    )))
    skipNextAutosaveRef.current = true

    if (nextType === 'grid') {
      const nextState = reconcileGridStateWithSharedTiles(targetRawState as GridWorkspaceState | null, sharedTiles, state.boardVisible)
      const restoredState: GridWorkspaceState = {
        ...nextState,
        viewMode: nextViewMode === 'fullview' ? 'fullview' : 'gridview',
      }
      restoreGridWorkspaceState(workspaceId, updatedWorkspace.name, restoredConfig, restoredState)
      await window.electron.canvas.save(workspaceId, restoredState, nextType)
      return
    }

    const nextState = reconcileCanvasStateWithSharedTiles(targetRawState as CanvasState | null, sharedTiles, state.boardVisible)
    const restoredState: CanvasState = {
      ...nextState,
      viewMode: nextViewMode === 'fullview' || nextViewMode === 'splitview' || nextViewMode === 'board'
        ? nextViewMode
        : 'canvas',
    }
    restoreWorkspaceState(workspaceId, updatedWorkspace.name, restoredConfig, restoredState)
    await window.electron.canvas.save(workspaceId, restoredState, nextType)
  }, [clearAutosave, restoreGridWorkspaceState, restoreWorkspaceState, saveToDisk])

  // Auto-save (debounced)
  const scheduleSave = useCallback(() => {
    if (!activeWorkspaceId) return

    clearAutosave()
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null
      // saveToDisk reads the live store, which may already hold another workspace.
      if (useCanvasStore.getState().activeWorkspaceId !== activeWorkspaceId) return
      void saveToDisk(activeWorkspaceId)
    }, 500)
  }, [activeWorkspaceId, clearAutosave, saveToDisk])

  useEffect(() => {
    if (!activeWorkspaceId) return

    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false
      return
    }

    scheduleSave()
  }, [tiles, nextZIndex, viewMode, fullviewActiveTileId, splitViewState, gridViewState, activeWorkspaceId, scheduleSave])

  // Viewport changes bypass React state, so persist them through the store subscription.
  useEffect(() => {
    return useCanvasStore.subscribe((state, previousState) => {
      if (state.viewport === previousState.viewport) return
      if (!state.activeWorkspaceId || skipNextAutosaveRef.current) return
      scheduleSave()
    })
  }, [scheduleSave])

  const tileCreationPickers = useTileCreationPickers()
  const { setShowProfilePicker, setShowNotePicker, closeProfilePicker } = tileCreationPickers

  const closePicker = useCallback(() => {
    closeProfilePicker()
    setShowWorkspaceManager(false)
    setShowSettings(false)
    setTileMenu(null)
    setTileEditor(null)
    setHomeOpen(false)
    cancelAppDialog()
  }, [closeProfilePicker])

  // Keyboard shortcuts (extracted hook)
  useKeyboardShortcuts({
    tiles: attachedTiles,
    focusedTileId,
    selectedTileIds,
    viewMode,
    fullviewActiveTileId,
    splitViewState,
    shortcuts,
    focusTile,
    selectTiles,
    setFullviewActiveTileId,
    setSplitViewState,
    activityOpen: activityOpen || homeOpen,
    onClosePicker: closePicker,
  })

  // Default profile
  const defaultProfile = availableProfiles.find((p) => p.id === 'bash') ??
    availableProfiles.find((p) => p.id === 'zsh') ??
    availableProfiles.find((p) => p.available)
  const sidebarWorkspaces = useMemo(
    () => getWorkspaceSidebarOrder(workspaceMetadata),
    [workspaceMetadata],
  )
  const [sidebarWorkspaceOrder] = useSidebarWorkspaceOrder()
  const activeSidebarWorkspaces = useMemo(
    () => getActiveSidebarWorkspaces(workspaceMetadata, sessionActiveWorkspaceIds, sidebarWorkspaceOrder),
    [sessionActiveWorkspaceIds, sidebarWorkspaceOrder, workspaceMetadata],
  )
  const toggleActiveWorkspaceExpanded = useCallback((workspaceId: string) => {
    setExpandedActiveWorkspaceIds((current) => {
      const next = new Set(current)
      if (next.has(workspaceId)) next.delete(workspaceId)
      else next.add(workspaceId)
      return next
    })
  }, [])

  const agentSessionWorkspaces = useMemo(
    () => sidebarWorkspaces.filter((workspace) => (
      workspace.id === activeWorkspaceId || sessionActiveWorkspaceIds.has(workspace.id)
    )),
    [activeWorkspaceId, sessionActiveWorkspaceIds, sidebarWorkspaces],
  )

  const unloadActiveWorkspace = useCallback(async (workspaceId: string): Promise<boolean> => {
    const state = useCanvasStore.getState()
    if (state.activeWorkspaceId !== workspaceId) return false

    const transitionId = ++workspaceTransitionRef.current
    clearAutosave()

    await saveToDisk(workspaceId, state.activeWorkspaceConfig.type)
    if (transitionId !== workspaceTransitionRef.current
      || useCanvasStore.getState().activeWorkspaceId !== workspaceId) return false

    await window.electron.floating.closeWorkspace(workspaceId)
    if (transitionId !== workspaceTransitionRef.current
      || useCanvasStore.getState().activeWorkspaceId !== workspaceId) return false

    resetFloatingRestore()
    resetBoard()
    resetWorkspaceStore()
    agentsView.closeSessionDialog()
    setActivityOpen(false)
    setShowProfilePicker(false)
    setShowNotePicker(false)
    setHomeOpen(true)
    return true
  }, [agentsView.closeSessionDialog, clearAutosave, resetBoard, resetFloatingRestore, resetWorkspaceStore, saveToDisk])

  const deactivateWorkspace = useCallback(async (workspace: WorkspaceMetadata) => {
    if (pendingWorkspaceDeactivationIds.has(workspace.id)) return

    try {
      const confirmed = await requestConfirm({
        title: t('workspace.deactivateConfirmTitle', { name: workspace.name }),
        message: t('workspace.deactivateConfirmMessage'),
        confirmLabel: t('workspace.deactivateConfirm'),
        warning: t('workspace.deactivateWarning'),
        danger: true,
      })
      if (!confirmed) return

      setPendingWorkspaceDeactivationIds((current) => new Set(current).add(workspace.id))

      if (useCanvasStore.getState().activeWorkspaceId === workspace.id) {
        const nextWorkspace = activeSidebarWorkspaces
          .filter((entry) => entry.id !== workspace.id)
          .slice(-1)[0]

        if (nextWorkspace) {
          recordWorkspaceSelection(nextWorkspace.id)
          await activateWorkspace(nextWorkspace)
        } else {
          const unloaded = await unloadActiveWorkspace(workspace.id)
          if (!unloaded && useCanvasStore.getState().activeWorkspaceId === workspace.id) return
        }
      }

      if (useCanvasStore.getState().activeWorkspaceId === workspace.id) return

      await registry.destroyWorkspace(workspace.id)
      await window.electron.terminal.closeWorkspace(workspace.id)
      unmarkWorkspaceSessionActive(workspace.id)
      clearWorkspaceAttentionCount(workspace.id)
    } catch (error) {
      console.error('[App] Failed to deactivate workspace:', error)
    } finally {
      setPendingWorkspaceDeactivationIds((current) => {
        if (!current.has(workspace.id)) return current

        const next = new Set(current)
        next.delete(workspace.id)
        return next
      })
    }
  }, [activeSidebarWorkspaces, activateWorkspace, clearWorkspaceAttentionCount, pendingWorkspaceDeactivationIds, recordWorkspaceSelection, registry, t, unloadActiveWorkspace, unmarkWorkspaceSessionActive])
  const terminalAttentionCounts = useMemo(() => {
    if (!terminalAttentionEnabled) return {}

    return Object.fromEntries(
      Object.entries(terminalAttention).map(([tileId, entry]) => [tileId, entry.count]),
    )
  }, [terminalAttention, terminalAttentionEnabled])
  const activeWorkspaceAttentionCount = useMemo(() => {
    if (!terminalAttentionEnabled) return 0
    return sumTerminalAttentionCounts(terminalAttention)
  }, [terminalAttention, terminalAttentionEnabled])

  useEffect(() => {
    if (!terminalAttentionEnabled) {
      clearAllWorkspaceAttentionCounts()
      return
    }

    updateWorkspaceAttentionCount(activeWorkspaceId, activeWorkspaceAttentionCount)
  }, [activeWorkspaceAttentionCount, activeWorkspaceId, clearAllWorkspaceAttentionCounts, terminalAttentionEnabled, updateWorkspaceAttentionCount])

  const canCreateNote = tileCreationAvailability.note
  const canCreateBrowser = tileCreationAvailability.browser
  const canCreateTimer = tileCreationAvailability.timer
  const remoteTerminalConfigured = Boolean(activeWorkspaceConfig.remoteTerminal)
  const workspaceRootPath = activeWorkspaceConfig.rootFolderPath?.trim() ?? ''
  const hasWorkspacePanel = Boolean(workspaceRootPath)
  const activeFilePath = useMemo(() => {
    const activeTileId = viewMode === 'fullview'
      ? fullviewActiveTileId
      : viewMode === 'splitview'
        ? splitViewState.focusedPanel === 'left'
          ? splitViewState.activeLeftTileId
          : splitViewState.activeRightTileId
        : focusedTileId
    const activeTile = activeTileId ? tiles.find((tile) => tile.id === activeTileId) : null
    return activeTile?.type === 'files' ? activeTile.filePath ?? null : null
  }, [focusedTileId, fullviewActiveTileId, splitViewState, tiles, viewMode])

  const handleWorkspaceConfigUpdated = useCallback((updatedWorkspace: WorkspaceMetadata) => {
    setWorkspace(updatedWorkspace.id, updatedWorkspace.name, updatedWorkspace.config)
    setWorkspaceMetadata((current) => current.map((workspace) => (
      workspace.id === updatedWorkspace.id
        ? { ...workspace, name: updatedWorkspace.name, config: updatedWorkspace.config }
        : workspace
    )))
  }, [setWorkspace])

  const openSettings = useCallback((section: SettingsSectionId = 'appearance') => {
    setSettingsSection(section)
    setShowSettings(true)
  }, [])

  const openWorkspaceEditor = useCallback((workspace: WorkspaceMetadata, initialTab?: WorkspaceDialogRequest['initialTab']) => {
    setWorkspaceEditor({
      mode: 'edit',
      workspaceId: workspace.id,
      request: {
        title: t('workspace.editWorkspace'),
        eyebrow: t('workspace.workspaceSettings'),
        confirmLabel: t('workspace.saveWorkspace'),
        typeEditable: false,
        workspaceId: workspace.id,
        initialTab,
        value: {
          type: workspace.config.type,
          name: workspace.name,
          rootFolderPath: workspace.config.rootFolderPath ?? '',
          initialCommand: workspace.config.initialCommand ?? '',
          customScripts: workspace.config.customScripts ?? [],
          terminalHistoryEnabled: workspace.config.terminalHistoryEnabled !== false,
          gitDiffEnabled: workspace.config.gitDiffEnabled,
          remoteTerminal: workspace.config.remoteTerminal ?? { host: '', user: '' },
          agentProvider: workspace.config.agentProvider,
          agentProviders: workspace.config.agentProviders,
          sourceControlRepositoryPaths: workspace.config.sourceControlRepositoryPaths,
        },
      },
    })
  }, [t])

  const openActiveWorkspaceEditor = useCallback((initialTab?: WorkspaceDialogRequest['initialTab']) => {
    if (!activeWorkspaceId) return
    const workspace = workspaceMetadata.find((entry) => entry.id === activeWorkspaceId)
    if (workspace) openWorkspaceEditor(workspace, initialTab)
  }, [activeWorkspaceId, openWorkspaceEditor, workspaceMetadata])

  // Saves an ad-hoc command from the run control as a custom workspace command.
  const saveActiveWorkspaceCommand = useCallback(async (command: string) => {
    if (!activeWorkspaceId) return
    const workspace = workspaceMetadata.find((entry) => entry.id === activeWorkspaceId)
    const customScripts = workspace?.config.customScripts ?? activeWorkspaceConfig.customScripts ?? []
    if (customScripts.some((script) => script.command === command)) return

    const updated = await window.electron.workspace.update(activeWorkspaceId, {
      config: {
        customScripts: [
          ...customScripts,
          {
            id: crypto.randomUUID().replace(/-/g, ''),
            name: command.length > 80 ? `${command.slice(0, 79)}…` : command,
            command,
          },
        ],
      },
    })
    if (!updated) return

    await refreshWorkspaceMetadata()
    if (useCanvasStore.getState().activeWorkspaceId === updated.id) {
      setWorkspace(updated.id, updated.name, updated.config)
    }
  }, [activeWorkspaceConfig.customScripts, activeWorkspaceId, refreshWorkspaceMetadata, setWorkspace, workspaceMetadata])

  const toggleWorkspacePanel = useCallback(() => {
    if (!activeWorkspaceId || !hasWorkspacePanel) return
    // Hiding a temporarily revealed panel undoes the reveal and keeps the saved preference.
    if (workspacePanelRevealedInFocus || workspacePanelRevealedInNarrowWindow) {
      if (workspacePanelRevealedInFocus) setWorkspacePanelHiddenByFocus(true)
      if (workspacePanelRevealedInNarrowWindow) setNarrowOverride((current) => ({ ...current, workspacePanel: false }))
      return
    }
    const revealWithNarrowOverride = !workspacePanelVisible
      && narrowWindow
      && mainView === 'workspace'
    const keepNarrowOverride = workspacePanelHiddenByWidth || revealWithNarrowOverride
    if (keepNarrowOverride) {
      setNarrowOverride((current) => current.workspacePanel ? current : { ...current, workspacePanel: true })
    }
    // While suppressed, the button reveals the panel instead of flipping the saved preference.
    if (workspacePanelSuppressed) {
      setWorkspacePanelHiddenByFocus(false)
      if (activeWorkspaceConfig.workspacePanelOpen) return
    }
    if (keepNarrowOverride && activeWorkspaceConfig.workspacePanelOpen) return
    if (!keepNarrowOverride) {
      setNarrowOverride((current) => current.workspacePanel ? { ...current, workspacePanel: false } : current)
    }

    void window.electron.workspace.update(activeWorkspaceId, {
      config: { workspacePanelOpen: !workspacePanelVisible },
    }).then((updatedWorkspace) => {
      if (!updatedWorkspace) return
      handleWorkspaceConfigUpdated(updatedWorkspace)
    })
  }, [activeWorkspaceConfig.workspacePanelOpen, activeWorkspaceId, handleWorkspaceConfigUpdated, hasWorkspacePanel, mainView, narrowWindow, workspacePanelHiddenByWidth, workspacePanelRevealedInFocus, workspacePanelRevealedInNarrowWindow, workspacePanelSuppressed, workspacePanelVisible])

  // Zoom toggle: switch between 100% and previous zoom
  const handleZoomToggle = useCallback(() => {
    const viewport = useCanvasStore.getState().viewport
    if (viewport.zoom === 1) {
      // Go back to previous zoom
      setViewport({
        tx: viewport.tx,
        ty: viewport.ty,
        zoom: prevZoomRef.current,
      })
    } else {
      // Save current, go to 100%
      prevZoomRef.current = viewport.zoom
      setViewport({ tx: 0, ty: 0, zoom: 1 })
    }
  }, [setViewport])

  const activateSplitTile = useCallback((panel: SplitPanelId, tileId: string) => {
    focusTile(tileId)
    selectTiles([tileId])
    setSplitPanelActiveTile(panel, tileId)
    setFullviewActiveTileId(tileId)
  }, [focusTile, selectTiles, setFullviewActiveTileId, setSplitPanelActiveTile])

  const revealTile = useCallback((tileId: string) => {
    const state = useCanvasStore.getState()
    const tile = state.tiles.find((entry) => entry.id === tileId)
    if (!tile) return

    state.focusTile(tileId)
    state.selectTiles([tileId])
    state.bringToFront(tileId)
    state.setFullviewActiveTileId(tileId)

    if (isTileDetached(tile)) {
      void window.electron.floating.focus(tileId)
      return
    }

    const workspaceType = state.activeWorkspaceConfig.type
    const currentMode = state.viewMode
    if (currentMode === 'fullview') return

    if (workspaceType === 'grid' && currentMode !== 'splitview') {
      if (currentMode === 'board') state.setViewMode('gridview')
      return
    }

    if (currentMode === 'splitview') {
      const split = state.splitViewState
      if (split.leftTileIds.includes(tileId)) {
        state.setSplitFocusedPanel('left')
        state.setSplitPanelActiveTile('left', tileId)
      } else if (split.rightTileIds.includes(tileId)) {
        state.setSplitFocusedPanel('right')
        state.setSplitPanelActiveTile('right', tileId)
      } else {
        const panel = split.focusedPanel
        state.setSplitViewState(panel === 'left'
          ? { ...split, leftTileIds: [...split.leftTileIds, tileId], activeLeftTileId: tileId }
          : { ...split, rightTileIds: [...split.rightTileIds, tileId], activeRightTileId: tileId })
      }
      return
    }

    if (currentMode === 'board') state.setViewMode('canvas')
    requestAnimationFrame(() => {
      requestAnimationFrame(() => getCanvasMethods()?.centerViewOnTile(tileId))
    })
  }, [])

  // Manual creation and duplication show the new tile in the current view.
  const revealCreatedTile = useCallback((tileId: string | null) => {
    if (tileId) revealTile(tileId)
  }, [revealTile])

  const openFileTile = useCallback(async (relativePath: string, options: FileTileOpenOptions = {}) => {
    const path = relativePath.trim()
    if (!workspaceRootPath || !path) throw new Error('A workspace file path is required')

    const initialState = useCanvasStore.getState()
    const request = fileTileOpenRequestsRef.current.begin(
      initialState.activeWorkspaceId,
      workspaceRootPath,
    )
    const size = getDefaultTileSize('files')
    const focusedTile = initialState.tiles.find((tile) => tile.id === initialState.focusedTileId)
    const position = focusedTile
      ? { x: focusedTile.x + focusedTile.width + 40, y: focusedTile.y }
      : {
          x: (-initialState.viewport.tx + 200) / initialState.viewport.zoom,
          y: (-initialState.viewport.ty + 150) / initialState.viewport.zoom,
        }
    const proposed: TileState = {
      id: `tile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: 'files',
      x: position.x,
      y: position.y,
      width: size.width,
      height: size.height,
      zIndex: initialState.nextZIndex,
      label: options.diff
        ? `${deriveFileTileTitle(path)} (${options.diff.commit ?? t(options.diff.staged ? 'files.diffStaged' : 'files.diffWorkingTree')})`
        : deriveFileTileTitle(path),
      filePath: path,
      filePreview: true,
      ...(options.diff ? { fileDiff: options.diff } : {}),
      ...(options.markdownView ? { fileMarkdownView: options.markdownView } : {}),
      ...(options.reveal ? { fileRevealRequest: { ...options.reveal, id: `${Date.now()}-${Math.random()}` } } : {}),
    }

    const initialPlan = planFileTileOpen(initialState.tiles, proposed)
    if (initialPlan.kind === 'focus-existing') {
      if (options.reveal) initialState.updateTile(initialPlan.tileId, { fileRevealRequest: { ...options.reveal, id: `${Date.now()}-${Math.random()}` } })
      revealTile(initialPlan.tileId)
      return
    }

    const getCurrentRequestState = () => {
      const current = useCanvasStore.getState()
      const currentRootPath = current.activeWorkspaceConfig.rootFolderPath?.trim() ?? ''
      return fileTileOpenRequestsRef.current.isCurrent(
        request,
        current.activeWorkspaceId,
        currentRootPath,
      ) ? current : null
    }
    let readResult: Awaited<ReturnType<typeof window.electron.files.read>> | null = null
    if (!options.diff && !isImageFilePath(path)) {
      try {
        readResult = await window.electron.files.read(workspaceRootPath, path)
      } catch (error) {
        if (!getCurrentRequestState()) return
        throw error
      }
    }
    const currentState = getCurrentRequestState()
    if (!currentState) return
    const initializedTile = readResult?.status === 'ready'
      ? {
          ...proposed,
          fileVersion: readResult.revision.sha256,
          fileChangeToken: readResult.revision.metadataToken,
        }
      : proposed
    const state = currentState
    const plan = planFileTileOpen(state.tiles, initializedTile)

    if (plan.kind === 'focus-existing') {
      if (options.reveal) state.updateTile(plan.tileId, { fileRevealRequest: { ...options.reveal, id: `${Date.now()}-${Math.random()}` } })
      revealTile(plan.tileId)
      return
    }

    if (plan.kind === 'reuse-preview') {
      state.setTiles(state.tiles.map((tile) => tile.id === plan.tile.id ? { ...plan.tile, ...(options.reveal ? { fileRevealRequest: { ...options.reveal, id: `${Date.now()}-${Math.random()}` } } : {}) } : tile))
      revealTile(plan.tile.id)
      return
    }

    if (state.activeWorkspaceConfig.type === 'grid' && state.tiles.length >= GRID_MAX_TILES) {
      throw new Error(`Grid workspaces can contain at most ${GRID_MAX_TILES} tiles.`)
    }
    state.addTile(plan.tile)
    revealTile(plan.tile.id)
  }, [revealTile, t, workspaceRootPath])

  // The store only holds the active workspace's tiles, which are the ones the explorer shows.
  const handleExplorerEntryRenamed = useCallback((oldPath: string, newPath: string) => {
    const state = useCanvasStore.getState()
    const updates = planFileTileRenames(state.tiles, oldPath, newPath, (tile) => (
      ` (${tile.fileDiff?.commit ?? t(tile.fileDiff?.staged ? 'files.diffStaged' : 'files.diffWorkingTree')})`
    ))
    for (const update of updates) {
      const wasPreview = state.tiles.find((tile) => tile.id === update.tileId)?.filePreview === true
      state.updateTile(update.tileId, update.patch)
      // A label patch pins preview tiles as if the user renamed the tile; a file rename should not.
      if (wasPreview) state.updateTile(update.tileId, { filePreview: true })
    }
  }, [t])

  const handleExplorerEntryTrashed = useCallback((path: string) => {
    const state = useCanvasStore.getState()
    for (const tileId of planFileTileClosures(state.tiles, path)) state.removeTile(tileId)
  }, [])

  useEffect(() => window.electron.floating.onNavigationRequested(({ workspaceId, kind, target, fileMarkdownView, fileReveal }) => {
    if (workspaceId !== useCanvasStore.getState().activeWorkspaceId) return
    if (kind === 'file') {
      void openFileTile(target, { markdownView: fileMarkdownView, reveal: fileReveal }).catch((error: unknown) => {
        console.error('[App] Failed to open file tile from floating navigation:', error)
      })
      return
    }
    addBrowser(target)
  }), [addBrowser, openFileTile])

  const handleSetViewMode = useCallback((mode: ViewMode) => {
    if (mode === 'board') {
      if (boardState.enabled) openBoard()
      return
    }

    const transition = resolveViewModeTransition({
      activeWorkspaceType,
      currentViewMode: viewMode,
      requestedMode: mode,
      focusedTileId,
      fullviewActiveTileId,
      tiles: attachedTiles,
      splitViewState,
    })

    if (!transition) return

    if (transition.workspaceTypeSwitch) {
      void switchWorkspaceType(transition.workspaceTypeSwitch, transition.viewMode)
      return
    }

    if (transition.fullviewActiveTileId !== undefined) {
      setFullviewActiveTileId(transition.fullviewActiveTileId)
    }

    if (transition.viewMode === 'gridview') {
      setViewMode('gridview')
      return
    }

    if (transition.viewMode === 'splitview') {
      if (attachedTiles.length < 2) return

      if (viewMode === 'splitview') {
        setSplitViewState({
          ...splitViewState,
          orientation: toggleSplitOrientation(splitViewState.orientation),
        })
        return
      }

      const activeTileId = focusedTileId && attachedTiles.some((tile) => tile.id === focusedTileId)
        ? focusedTileId
        : fullviewActiveTileId
      const nextSplitState = normalizeSplitViewForTiles(splitViewState, attachedTiles, activeTileId)
      setSplitViewState(nextSplitState)
      const nextActiveId = nextSplitState.focusedPanel === 'left'
        ? nextSplitState.activeLeftTileId
        : nextSplitState.activeRightTileId
      if (nextActiveId) {
        focusTile(nextActiveId)
        selectTiles([nextActiveId])
        setFullviewActiveTileId(nextActiveId)
      }
    }

    setViewMode(transition.viewMode)
  }, [activeWorkspaceType, attachedTiles, boardState.enabled, focusTile, focusedTileId, fullviewActiveTileId, openBoard, selectTiles, setFullviewActiveTileId, setSplitViewState, setViewMode, splitViewState, switchWorkspaceType, viewMode])

  // Shared by the top bar and the command palette so both leave an overlay the same way.
  const selectViewMode = useCallback((mode: ViewMode) => {
    const overlayOpen = mainView !== 'workspace'
    setHomeOpen(false)
    setActivityOpen(false)
    // Leaving Activity or Home for the view underneath restores it as it was,
    // instead of toggling it (split orientation, canvas/grid swap).
    if (overlayOpen && mode === viewMode) return
    // Pressing Focus again in the workspace switches the Focus variant, like Split flips its orientation.
    if (mode === 'fullview' && viewMode === 'fullview') {
      setTerminalReadingMode(!terminalReadingMode)
      return
    }
    handleSetViewMode(mode)
  }, [handleSetViewMode, mainView, setTerminalReadingMode, terminalReadingMode, viewMode])

  const openTileEditor = useCallback((tile: TileState) => {
    setTileMenu(null)
    setTileEditor({
      tileId: tile.id,
      request: {
        title: t('ui.editTile', { tile: getTileTypeLabel(tile.type, t) }),
        confirmLabel: t('ui.saveTile', { tile: getTileTypeLabel(tile.type, t) }),
        tileType: tile.type,
        shellProfileId: tile.shellProfileId,
        value: {
          label: tile.label ?? '',
          startupCommand: tile.type === 'terminal' ? tile.startupCommand ?? '' : '',
          notificationsMuted: tile.notificationsMuted === true,
        },
      },
    })
  }, [t])

  const handleConfirmTileEditor = useCallback((value: TileEditorValue) => {
    if (!tileEditor) return

    const tile = tiles.find((entry) => entry.id === tileEditor.tileId)
    if (!tile) {
      setTileEditor(null)
      return
    }

    const patch: Partial<TileState> = {
      label: value.label.trim() || undefined,
    }

    if (tile.type === 'terminal') {
      patch.startupCommand = value.startupCommand.trim() || undefined
    }

    if (tile.type === 'terminal') {
      patch.notificationsMuted = value.notificationsMuted ? true : undefined
    }

    updateTile(tile.id, patch)
    setTileEditor(null)
  }, [tileEditor, tiles, updateTile])

  const toggleTileNotificationsMuted = useCallback((tile: TileState) => {
    updateTile(tile.id, { notificationsMuted: tile.notificationsMuted ? undefined : true })
  }, [updateTile])

  const openTileConfigurationMenu = useCallback((tileId: string, trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect()
    setTileMenu({ tileId, x: rect.left, y: rect.bottom + 6 })
  }, [])

  const focusTileInFullview = useCallback((tile: TileState) => {
    setTileMenu(null)
    focusTile(tile.id)
    selectTiles([tile.id])
    setFullviewActiveTileId(tile.id)
    setViewMode('fullview')
  }, [focusTile, selectTiles, setFullviewActiveTileId, setViewMode])

  const focusAgentTile = useCallback((tileId: string) => {
    const tile = useCanvasStore.getState().tiles.find((entry) => entry.id === tileId)
    if (!tile) return
    focusTileInFullview(tile)
  }, [focusTileInFullview])

  const openActivityWorkspace = useCallback((workspace: WorkspaceMetadata) => {
    agentsView.closeSessionDialog()
    setActivityOpen(false)
    setHomeOpen(false)
    switchWorkspace(workspace)
  }, [agentsView.closeSessionDialog, switchWorkspace])

  // 'focus' opens the session tile in Focus like other agent tiles; 'current-view' shows it where the view put it.
  const openAgentsViewSession = useCallback((workspaceId: string, tileId: string, reveal: 'current-view' | 'focus' = 'focus') => {
    setHomeOpen(false)
    setActivityOpen(false)
    agentsView.closeSessionDialog()
    if (workspaceId !== activeWorkspaceId) {
      const workspace = sidebarWorkspaces.find((entry) => entry.id === workspaceId)
      if (!workspace) return
      pendingAgentSessionSourceRef.current = activeWorkspaceId
      switchWorkspace(workspace)
    }
    setPendingAgentSession({ workspaceId, tileId, reveal })
  }, [activeWorkspaceId, agentsView.closeSessionDialog, sidebarWorkspaces, switchWorkspace])

  const pendingAgentSessionTileReady = useCanvasStore((state) => (
    pendingAgentSession !== null
    && state.activeWorkspaceId === pendingAgentSession.workspaceId
    && state.tiles.some((tile) => tile.id === pendingAgentSession.tileId)
  ))
  useEffect(() => {
    if (!pendingAgentSession) return
    if (pendingAgentSessionTileReady) {
      if (pendingAgentSession.reveal === 'focus') focusAgentTile(pendingAgentSession.tileId)
      else revealTile(pendingAgentSession.tileId)
      pendingAgentSessionSourceRef.current = ''
      setPendingAgentSession(null)
      return
    }
    // Moving on to a third workspace before the tile appears cancels the reveal.
    if (activeWorkspaceId !== pendingAgentSession.workspaceId && activeWorkspaceId !== pendingAgentSessionSourceRef.current) {
      pendingAgentSessionSourceRef.current = ''
      setPendingAgentSession(null)
    }
  }, [activeWorkspaceId, focusAgentTile, pendingAgentSession, pendingAgentSessionTileReady, revealTile])

  // A new Ctrl+N session joins the current view: Focus shows it, Grid appends it, Split adds it to the active panel.
  const handleAgentSessionCreated = useCallback((result: AgentSessionCreateResult) => {
    openAgentsViewSession(result.workspaceId, result.tileId, 'current-view')
  }, [openAgentsViewSession])

  // A bot opened a session through its Yira tools: show it like any session opened from the sidebar.
  const openAgentsViewSessionRef = useRef(openAgentsViewSession)
  openAgentsViewSessionRef.current = openAgentsViewSession
  useEffect(() => {
    if (!window.electron.bots?.onOpenSession) return
    return window.electron.bots.onOpenSession((event) => {
      openAgentsViewSessionRef.current(event.workspaceId, event.tileId, 'focus')
    })
  }, [])

  // 'focus' opens the tile in Focus; 'current-view' focuses it and leaves the view as it is.
  const goToWorkspaceTerminal = useCallback((workspace: WorkspaceMetadata, tileId: string | null, reveal: 'current-view' | 'focus' = 'focus') => {
    agentsView.closeSessionDialog()
    setActivityOpen(false)
    setHomeOpen(false)
    void (async () => {
      try {
        if (workspace.id !== useCanvasStore.getState().activeWorkspaceId) {
          recordWorkspaceSelection(workspace.id)
          await activateWorkspace(workspace)
        }
        const state = useCanvasStore.getState()
        const focusTileId = resolveActivationFocusTarget({
          tiles: state.tiles,
          requestedWorkspaceId: workspace.id,
          activeWorkspaceId: state.activeWorkspaceId,
          tileId,
        })
        if (!focusTileId) return
        if (reveal === 'current-view') {
          revealTile(focusTileId)
          return
        }
        const tile = state.tiles.find((entry) => entry.id === focusTileId)
        if (!tile) return
        if (isTileDetached(tile)) {
          focusTile(tile.id)
          selectTiles([tile.id])
          setFullviewActiveTileId(tile.id)
          void window.electron.floating.focus(tile.id)
          return
        }
        focusTileInFullview(tile)
      } catch (error) {
        console.error('[App] Failed to navigate to workspace terminal:', error)
      }
    })()
  }, [activateWorkspace, agentsView.closeSessionDialog, focusTile, focusTileInFullview, recordWorkspaceSelection, revealTile, selectTiles, setFullviewActiveTileId])

  const closeTileMenu = useCallback(() => setTileMenu(null), [])
  useAgentAlerts({ workspaceMetadata, goToWorkspaceTerminal, openAgentsViewSession, closeTileMenu })

  const openAgentSession = useCallback((workspace: WorkspaceMetadata, session: AgentActiveSession) => {
    if (getAgentSessionSurface(session) === 'agents-view') {
      openAgentsViewSession(workspace.id, session.tileId)
      return
    }
    goToWorkspaceTerminal(workspace, session.tileId)
  }, [goToWorkspaceTerminal, openAgentsViewSession])

  const focusAgentTerminal = useCallback((session: AgentActiveSession) => {
    registry.get({ workspaceId: session.workspaceId, tileId: session.tileId })?.focus()
  }, [registry])

  const canOpenSessionInSplit = useCallback((session: AgentActiveSession): boolean => {
    if (session.workspaceId !== activeWorkspaceId) return false
    if (!attachedTiles.some((tile) => tile.id === session.tileId)) return false
    const currentTileId = viewMode === 'fullview' ? fullviewActiveTileId : focusedTileId
    return Boolean(currentTileId && currentTileId !== session.tileId)
  }, [activeWorkspaceId, attachedTiles, focusedTileId, fullviewActiveTileId, viewMode])

  const [draggedAgentTileId, setDraggedAgentTileId] = useState<string | null>(null)
  const clearDraggedAgentTile = useCallback(() => setDraggedAgentTileId(null), [])

  const canDragAgentToSplit = useCallback((session: AgentActiveSession): boolean => (
    !tilesHidden
    && session.workspaceId === activeWorkspaceId
    && attachedTiles.some((tile) => tile.id === session.tileId)
    && canDropTileInSplit(viewMode, session.tileId, fullviewActiveTileId)
  ), [activeWorkspaceId, attachedTiles, fullviewActiveTileId, tilesHidden, viewMode])

  const canOpenAgentMenu = useCallback((session: AgentActiveSession): boolean => (
    session.workspaceId === activeWorkspaceId && tiles.some((tile) => tile.id === session.tileId)
  ), [activeWorkspaceId, tiles])

  const openAgentMenu = useCallback((session: AgentActiveSession, trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect()
    // Right-align the menu (200px minimum width) with the button.
    setTileMenu({ tileId: session.tileId, x: Math.max(8, rect.right - 200), y: rect.bottom + 4, fromSidebar: true })
  }, [])

  const startAgentDrag = useCallback((session: AgentActiveSession) => {
    // Chromium can cancel a drag when the DOM changes during dragstart, so the overlay appears on the next task.
    window.setTimeout(() => setDraggedAgentTileId(session.tileId), 0)
  }, [])

  const dropAgentInSplitPanel = useCallback((panel: SplitPanelId) => {
    const tileId = draggedAgentTileId
    setDraggedAgentTileId(null)
    if (!tileId) return

    const state = useCanvasStore.getState()
    if (state.viewMode === 'splitview') {
      setSplitViewState(showTileInSplitPanel(state.splitViewState, tileId, panel))
    } else if (state.fullviewActiveTileId && canDropTileInSplit(state.viewMode, tileId, state.fullviewActiveTileId)) {
      setSplitViewState(placeTileBeside(state.splitViewState, tileId, state.fullviewActiveTileId, panel))
      keepWorkspacePanelOnViewChangeRef.current = true
      setViewMode('splitview')
    } else {
      return
    }

    focusTile(tileId)
    selectTiles([tileId])
    setFullviewActiveTileId(tileId)
  }, [draggedAgentTileId, focusTile, selectTiles, setFullviewActiveTileId, setSplitViewState, setViewMode])

  const openCommandPaletteSession = useCallback((
    session: AgentActiveSession,
    options: { split: boolean },
  ) => {
    const workspace = workspaceMetadata.find((entry) => entry.id === session.workspaceId)
    if (!workspace) return

    if (options.split && canOpenSessionInSplit(session)) {
      const currentTileId = viewMode === 'fullview' ? fullviewActiveTileId : focusedTileId
      if (!currentTileId) return
      agentsView.closeSessionDialog()
      setHomeOpen(false)
      setActivityOpen(false)
      setSplitViewState(placeTilesSideBySide(
        useCanvasStore.getState().splitViewState,
        currentTileId,
        session.tileId,
      ))
      setFullviewActiveTileId(session.tileId)
      setViewMode('splitview')
      return
    }

    openAgentSession(workspace, session)
  }, [agentsView.closeSessionDialog, canOpenSessionInSplit, focusedTileId, fullviewActiveTileId, openAgentSession, setFullviewActiveTileId, setSplitViewState, setViewMode, viewMode, workspaceMetadata])

  const detachTile = useCallback((tile: TileState) => {
    if (!activeWorkspaceId || isTileDetached(tile)) return
    detachTileToFloating(tile.id)
    void window.electron.floating.open(activeWorkspaceId, tile.id, tile.floating?.bounds)
  }, [activeWorkspaceId, detachTileToFloating])

  const duplicateTileFromMenu = useCallback((tile: TileState) => {
    revealCreatedTile(duplicateTerminalTile(tile.id))
  }, [duplicateTerminalTile, revealCreatedTile])

  const bumpTileRefreshKey = useCallback((tileId: string) => {
    setTileRefreshKeys((current) => ({
      ...current,
      [tileId]: (current[tileId] ?? 0) + 1,
    }))
  }, [])

  const requestRefreshTileConfirmation = useCallback((tile: TileState) => {
    const label = tile.label ?? getTileTypeLabel(tile.type, t)

    const [title, message, cancelLabel] = tile.type === 'terminal'
      ? [t('ui.refreshTerminal'), t('ui.refreshTerminalMessage', { label }), t('ui.keepRunning')]
      : tile.type === 'browser'
        ? [t('ui.refreshBrowser'), t('ui.refreshBrowserMessage', { label }), t('ui.keepCurrent')]
        : tile.type === 'note'
          ? [t('ui.refreshNote'), t('ui.refreshNoteMessage', { label }), t('ui.keepEditing')]
          : [t('ui.refreshTile'), t('ui.refreshTileMessage', { label }), t('ui.keepEditing')]

    return requestConfirm({
      title,
      message,
      confirmLabel: t('common.refresh'),
      cancelLabel,
      // Reloading a browser tile discards nothing.
      danger: tile.type !== 'browser',
    })
  }, [t])

  const handleRefreshTile = useCallback(async (tile: TileState) => {
    setTileMenu(null)

    const workspaceId = activeWorkspaceId
    const terminalTarget = tile.type === 'terminal' && workspaceId
      ? { workspaceId, tileId: tile.id }
      : null
    const confirmed = await requestRefreshTileConfirmation(tile)
    if (!confirmed) return

    if (terminalTarget) {
      await destroyTerminalRuntime(registry, terminalTarget, true, window.electron.terminal.destroyCurrent)
      clearTerminalTitle(terminalTarget.tileId)
    }

    bumpTileRefreshKey(tile.id)
  }, [activeWorkspaceId, bumpTileRefreshKey, clearTerminalTitle, registry, requestRefreshTileConfirmation])

  const handleConfirmWorkspaceEditor = useCallback(async (value: WorkspaceDialogValue) => {
    if (!workspaceEditor) return

    if (workspaceEditor.mode === 'create') {
      if (activeWorkspaceId) {
        clearAutosave()

        await saveToDisk(activeWorkspaceId)
      }

      const created = await window.electron.workspace.create({
        type: value.type,
        name: value.name,
        rootFolderPath: value.rootFolderPath || undefined,
        initialCommand: value.initialCommand || undefined,
        customScripts: value.customScripts ?? [],
        terminalHistoryEnabled: value.terminalHistoryEnabled,
        gitDiffEnabled: value.gitDiffEnabled,
        remoteTerminal: value.remoteTerminal,
        agentProvider: value.agentProvider,
        agentProviders: value.agentProviders,
        sourceControlRepositoryPaths: value.sourceControlRepositoryPaths,
      })
      await refreshWorkspaceMetadata()
      setWorkspaceEditor(null)
      await activateWorkspace(created, { persistCurrent: false, updateMain: false })
      return
    }

    const updated = await window.electron.workspace.update(workspaceEditor.workspaceId, {
      name: value.name,
      config: {
        rootFolderPath: value.rootFolderPath || undefined,
        initialCommand: value.initialCommand || undefined,
        customScripts: value.customScripts ?? [],
        terminalHistoryEnabled: value.terminalHistoryEnabled,
        gitDiffEnabled: value.gitDiffEnabled !== false,
        remoteTerminal: value.remoteTerminal,
        agentProvider: value.agentProvider,
        agentProviders: value.agentProviders,
        sourceControlRepositoryPaths: value.sourceControlRepositoryPaths,
      },
    })
    if (!updated) return

    const list = await refreshWorkspaceMetadata()
    setWorkspaceEditor(null)

    if (updated.id === activeWorkspaceId) {
      setWorkspace(updated.id, updated.name, updated.config)
      const refreshed = list.find((workspace) => workspace.id === updated.id) ?? updated
      void activateWorkspace(refreshed, { persistCurrent: false, updateMain: false })
    }
  }, [activateWorkspace, activeWorkspaceId, clearAutosave, refreshWorkspaceMetadata, saveToDisk, setWorkspace, workspaceEditor])

  const handleSaveWorkspaceManagement = useCallback(async (entries: WorkspaceManagementEntry[]) => {
    if (activeWorkspaceId) {
      clearAutosave()

      await saveToDisk(activeWorkspaceId)
    }

    const result = await window.electron.workspace.commitManagementChanges({ workspaces: entries })

    await destroyRemovedWorkspaceRuntimes(registry, result.removedWorkspaceIds)
    pruneSessionActiveWorkspaceIds(result.workspaces.map((workspace) => workspace.id))
    setWorkspaceMetadata(result.workspaces)
    if (result.removedWorkspaceIds.length > 0) {
      pruneWorkspaceAttentionCounts(result.workspaces.map((workspace) => workspace.id))
    }
    setShowWorkspaceManager(false)

    if (!result.activeWorkspace) {
      resetWorkspaceStore()
      const dialogCopy = getWorkspaceDialogCopy('first', t)
      setWorkspaceEditor({
        mode: 'create',
        request: {
          title: dialogCopy.title,
          eyebrow: dialogCopy.eyebrow,
          confirmLabel: dialogCopy.confirmLabel,
          canCancel: false,
          typeEditable: true,
          value: createEmptyWorkspaceDialogValue(),
        },
      })
      return
    }

    if (result.activeWorkspace.id === activeWorkspaceId) {
      setWorkspace(result.activeWorkspace.id, result.activeWorkspace.name, result.activeWorkspace.config)
      return
    }

    await activateWorkspace(result.activeWorkspace, { persistCurrent: false, updateMain: false })
  }, [activeWorkspaceId, activateWorkspace, clearAutosave, pruneSessionActiveWorkspaceIds, pruneWorkspaceAttentionCounts, registry, resetWorkspaceStore, saveToDisk, setWorkspace, t])

  const openCreateWorkspaceDialog = useCallback(() => {
    const dialogCopy = getWorkspaceDialogCopy('new', t)
    setWorkspaceEditor({
      mode: 'create',
      request: {
        title: dialogCopy.title,
        eyebrow: dialogCopy.eyebrow,
        confirmLabel: dialogCopy.confirmLabel,
        typeEditable: true,
        value: createEmptyWorkspaceDialogValue({ customScripts: [] }),
      },
    })
  }, [t])

  const openHome = useCallback(() => {
    agentsView.closeSessionDialog()
    setActivityOpen(false)
    setShowProfilePicker(false)
    setShowNotePicker(false)
    setHomeOpen(true)
  }, [agentsView.closeSessionDialog])

  useEffect(() => {
    const handleOpenHomeShortcut = (event: KeyboardEvent): void => {
      if (isShortcutCaptureTarget(event.target) || !matchesShortcut(event, openHomeShortcut)) return

      event.preventDefault()
      event.stopPropagation()
      openHome()
    }
    window.addEventListener('keydown', handleOpenHomeShortcut, true)
    return () => window.removeEventListener('keydown', handleOpenHomeShortcut, true)
  }, [openHome, openHomeShortcut])

  const selectWorkspaceFromHome = useCallback((workspace: WorkspaceMetadata) => {
    agentsView.closeSessionDialog()
    setActivityOpen(false)
    switchWorkspace(workspace)
  }, [agentsView.closeSessionDialog, switchWorkspace])

  const createTerminalFromSidebar = useCallback(() => {
    if (availableProfiles.length <= 1 && defaultProfile && !remoteTerminalConfigured) {
      revealCreatedTile(addTerminal(defaultProfile.id))
      setShowProfilePicker(false)
      setShowNotePicker(false)
      return
    }
    setShowNotePicker(false)
    setShowProfilePicker((v) => !v)
  }, [availableProfiles.length, defaultProfile, addTerminal, remoteTerminalConfigured, revealCreatedTile])

  const handleBoardButton = useCallback(async () => {
    if (!activeWorkspaceId) return
    closeProfilePicker()
    await pressBoardButton()
  }, [activeWorkspaceId, closeProfilePicker, pressBoardButton])

  const { getSessionActions, pinSessionTileById, agentSessionTileActions } = useAgentSessionActions({
    activeWorkspaceId,
    sessions: agentsView.sessions,
    defaultProfile,
    agentTilesEnabled: tileCreationAvailability.agent,
    closeSessionDialog: agentsView.closeSessionDialog,
    openSession: openCommandPaletteSession,
    canOpenSessionInSplit,
    closeAgentsSession,
  })

  const activeTileMenu = tileMenu ? tiles.find((tile) => tile.id === tileMenu.tileId) ?? null : null
  const tileMenuItems: MenuItem[] = activeTileMenu
    ? buildTileConfigurationMenuItems({
        tile: activeTileMenu,
        onEdit: openTileEditor,
        onDuplicate: duplicateTileFromMenu,
        onRefresh: handleRefreshTile,
        onToggleNotificationsMuted: toggleTileNotificationsMuted,
        onToggleLock: (tile) => updateTile(tile.id, { locked: !tile.locked }),
        onPinSession: agentSessionTileActions.getPinState(activeTileMenu.id)?.disabled === false
          ? (tile) => pinSessionTileById(tile.id)
          : undefined,
        onClose: tileMenu?.fromSidebar ? (tile) => closeTileFromSidebar(tile) : undefined,
        onBeforeAction: () => setTileMenu(null),
        translate: (key) => t(key),
      })
    : []
  const sortedTiles = sortedAttachedTiles

  useEffect(() => {
    if (attachedTiles.length === 0) {
      setFullviewActiveTileId(null)
      return
    }

    if (!fullviewActiveTileId || !attachedTiles.some((tile) => tile.id === fullviewActiveTileId)) {
      const fallback = focusedTileId && attachedTiles.some((tile) => tile.id === focusedTileId)
        ? focusedTileId
        : sortedTiles[0]?.id ?? null
      setFullviewActiveTileId(fallback)
    }
  }, [attachedTiles, sortedTiles, fullviewActiveTileId, focusedTileId, viewMode, setFullviewActiveTileId, setViewMode])

  useEffect(() => {
    if (viewMode === 'board' && (!boardState.enabled || !boardVisible)) {
      setViewMode(activeWorkspaceType === 'grid' ? 'gridview' : 'fullview')
      return
    }

    if (activeWorkspaceType === 'grid' && viewMode !== 'gridview' && viewMode !== 'fullview' && viewMode !== 'board' && viewMode !== 'splitview') {
      setViewMode('gridview')
      return
    }

    if (activeWorkspaceType === 'canvas' && viewMode === 'gridview') {
      setViewMode('fullview')
    }
  }, [activeWorkspaceType, boardState.enabled, boardVisible, setViewMode, viewMode])

  useEffect(() => {
    if (viewMode !== 'splitview') return

    if (attachedTiles.length < 2) {
      const fallback = attachedTiles[0]?.id ?? null
      setFullviewActiveTileId(fallback)
      if (fallback) {
        focusTile(fallback)
        selectTiles([fallback])
        setViewMode('fullview')
      } else {
        setViewMode('canvas')
      }
      return
    }

    const normalized = normalizeSplitViewForTiles(splitViewState, sortedTiles, fullviewActiveTileId ?? focusedTileId)
    if (!areSplitViewStatesEqual(splitViewState, normalized)) {
      setSplitViewState(normalized)
    }
  }, [activeWorkspaceType, attachedTiles, focusTile, focusedTileId, fullviewActiveTileId, selectTiles, setFullviewActiveTileId, setSplitViewState, setViewMode, sortedTiles, splitViewState, viewMode])

  const closeTileFromFullview = useCallback(async (tileId: string) => {
    const ordered = attachedTiles.slice().sort((a, b) => b.zIndex - a.zIndex)
    const index = ordered.findIndex((tile) => tile.id === tileId)
    const fallback =
      ordered[index + 1]?.id ??
      ordered[index - 1]?.id ??
      null

    const deleted = await deleteTile(tileId)
    if (!deleted) return

    if (fullviewActiveTileId === tileId) {
      setFullviewActiveTileId(fallback)
      if (!fallback) setViewMode('canvas')
    }
  }, [attachedTiles, fullviewActiveTileId, deleteTile, setFullviewActiveTileId, setViewMode])

  const closeTileFromSplitview = useCallback(async (panel: SplitPanelId, tileId: string) => {
    const panelIds = panel === 'left' ? splitViewState.leftTileIds : splitViewState.rightTileIds
    const otherPanelIds = panel === 'left' ? splitViewState.rightTileIds : splitViewState.leftTileIds
    const activeTileId = panel === 'left' ? splitViewState.activeLeftTileId : splitViewState.activeRightTileId
    const index = panelIds.indexOf(tileId)
    const fallback =
      panelIds[index + 1] ??
      panelIds[index - 1] ??
      null
    const otherFallback = panel === 'left'
      ? splitViewState.activeRightTileId ?? otherPanelIds[0] ?? null
      : splitViewState.activeLeftTileId ?? otherPanelIds[0] ?? null

    const deleted = await deleteTile(tileId)
    if (!deleted) return

    if (panelIds.length === 1) {
      setFullviewActiveTileId(otherFallback)
      if (otherFallback) {
        focusTile(otherFallback)
        selectTiles([otherFallback])
        setViewMode('fullview')
      } else {
        setViewMode('canvas')
      }
      return
    }

    if (activeTileId === tileId && fallback) {
      activateSplitTile(panel, fallback)
    }
  }, [activateSplitTile, deleteTile, focusTile, selectTiles, setFullviewActiveTileId, setViewMode, splitViewState])

  // A row can close a tile from any view, so it reuses the close path of the current view.
  const closeTileFromSidebar = useCallback(async (tile: TileState) => {
    const state = useCanvasStore.getState()
    if (state.viewMode === 'fullview') return closeTileFromFullview(tile.id)
    if (state.viewMode === 'splitview') {
      if (state.splitViewState.leftTileIds.includes(tile.id)) return closeTileFromSplitview('left', tile.id)
      if (state.splitViewState.rightTileIds.includes(tile.id)) return closeTileFromSplitview('right', tile.id)
    }
    await deleteTile(tile.id)
  }, [closeTileFromFullview, closeTileFromSplitview, deleteTile])

  const moveTileToSplitPanel = useCallback((tileId: string, targetPanel: SplitPanelId) => {
    const sourcePanel = splitViewState.leftTileIds.includes(tileId)
      ? 'left'
      : splitViewState.rightTileIds.includes(tileId)
        ? 'right'
        : null

    if (sourcePanel === targetPanel) {
      activateSplitTile(targetPanel, tileId)
      return
    }

    const sourceIds = sourcePanel === 'left'
      ? splitViewState.leftTileIds
      : sourcePanel === 'right'
        ? splitViewState.rightTileIds
        : []
    if (sourcePanel && sourceIds.length <= 1) return

    const leftTileIds = splitViewState.leftTileIds.filter((id) => id !== tileId)
    const rightTileIds = splitViewState.rightTileIds.filter((id) => id !== tileId)
    const nextLeftIds = targetPanel === 'left' ? [...leftTileIds, tileId] : leftTileIds
    const nextRightIds = targetPanel === 'right' ? [...rightTileIds, tileId] : rightTileIds
    const sourceFallback = sourceIds.find((id) => id !== tileId) ?? null

    setSplitViewState({
      leftTileIds: nextLeftIds,
      rightTileIds: nextRightIds,
      activeLeftTileId: targetPanel === 'left'
        ? tileId
        : splitViewState.activeLeftTileId === tileId
          ? sourceFallback
          : splitViewState.activeLeftTileId,
      activeRightTileId: targetPanel === 'right'
        ? tileId
        : splitViewState.activeRightTileId === tileId
          ? sourceFallback
          : splitViewState.activeRightTileId,
      focusedPanel: targetPanel,
      orientation: splitViewState.orientation,
    })
    activateSplitTile(targetPanel, tileId)
  }, [activateSplitTile, setSplitViewState, splitViewState])

  const agentTileProvider = activeWorkspaceId ? agentsView.effectiveProvider : null
  const resumeHistoryInTile = tileCreationAvailability.agent && defaultProfile
    ? (item: AgentSessionHistoryItem) => {
        // Reuse the tile that already holds this conversation instead of opening it twice.
        const existing = tiles.find((tile) => tile.agent?.provider === item.provider && tile.agent.sessionId === item.identifier)
        // A cwd marks the tile as a saved conversation, so it resumes after an app restart.
        const tileId = existing?.id ?? addTerminal(defaultProfile.id, {
          provider: item.provider,
          sessionId: item.identifier,
          cwd: sanitizeAgentCwd(item.cwd) ?? '.',
        })
        if (!tileId) return
        setActivityOpen(false)
        focusAgentTile(tileId)
      }
    : undefined
  const tileCreationSelectorProps: TileCreationSelectorProps = {
    canCreateAgent: Boolean(tileCreationAvailability.agent && agentTileProvider && defaultProfile),
    canCreateNote,
    canCreateBrowser,
    canCreateTimer,
    canCreateBoard: Boolean(activeWorkspaceId),
    boardEnabled,
    boardVisible,
    onCreateTerminal: createTerminalFromSidebar,
    onCreateAgent: () => {
      if (!tileCreationAvailability.agent) return
      setShowProfilePicker(false)
      setShowNotePicker(false)
      if (!agentTileProvider || !defaultProfile) return
      // A preset Claude session ID lets the tile resume the conversation after the agent exits.
      const sessionId = agentTileProvider === 'claude' ? crypto.randomUUID() : undefined
      const previousFullviewTileId = viewMode === 'fullview' ? fullviewActiveTileId : null
      const tileId = addTerminal(defaultProfile.id, { provider: agentTileProvider, ...(sessionId ? { sessionId } : {}) })
      // Focus view shows one tile only: open a split so the new agent appears next to the current tile.
      if (tileId && previousFullviewTileId && previousFullviewTileId !== tileId) {
        setSplitViewState(placeTilesSideBySide(useCanvasStore.getState().splitViewState, previousFullviewTileId, tileId))
        setFullviewActiveTileId(tileId)
        setViewMode('splitview')
        return
      }
      revealCreatedTile(tileId)
    },
    onCreateNote: () => {
      setShowProfilePicker(false)
      setShowNotePicker((value) => !value)
    },
    onCreateBrowser: () => {
      setShowProfilePicker(false)
      revealCreatedTile(addBrowser())
    },
    onCreateTimer: () => {
      setShowProfilePicker(false)
      useZenStore.getState().setMenuOpen(true)
    },
    onCreateBoard: () => {
      void handleBoardButton()
    },
    onOpenBoard: openBoard,
    boardBadge: boardReviewLabel,
    boardBadgeTitle: boardReviewLabel
      ? `${boardReviewCount} board ${boardReviewCount === 1 ? 'task' : 'tasks'} waiting for review`
      : undefined,
  }
  const openNewSessionFromPalette = useCallback((prompt?: string) => {
    agentsView.showNewSessionStep(undefined, prompt)
  }, [agentsView.showNewSessionStep])
  const openFileFromCommandPalette = useCallback((entry: FileSearchEntry) => {
    agentsView.closeSessionDialog()
    setHomeOpen(false)
    setActivityOpen(false)
    void openFileTile(entry.relativePath).catch((error: unknown) => {
      console.error('[App] Failed to open file from the command palette:', error)
    })
  }, [agentsView.closeSessionDialog, openFileTile])
  const {
    commandPaletteActions,
    runCommandPaletteAction,
    commandPaletteNewSessionDetail,
    commandPaletteSearchFiles,
  } = useCommandPaletteActions({
    activeWorkspaceId,
    activeWorkspaceName,
    workspaceRootPath,
    provider: agentsView.effectiveProvider,
    scripts: paletteScripts,
    viewMode,
    mainView,
    openHomeShortcut,
    defaultProfile,
    canSplitView: attachedTiles.length >= 2,
    canCreateAgent: Boolean(tileCreationSelectorProps.canCreateAgent),
    canCreateNote,
    canCreateBrowser,
    hasWorkspacePanel,
    addTerminal,
    addNote,
    addBrowser,
    revealCreatedTile,
    createAgent: tileCreationSelectorProps.onCreateAgent,
    closePalette: agentsView.closeSessionDialog,
    selectViewMode,
    openHome,
    toggleSidebar,
    toggleWorkspacePanel,
    openSettings,
  })
  const agentTextSendContext = useMemo(() => ({
    sendText: agentsView.openNewSessionDialogWithPrompt,
  }), [agentsView.openNewSessionDialogWithPrompt])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-bg-primary text-text-primary">
      <TerminalProcessActivitySubscription />
      <TopBar
        hasWorkspace={Boolean(activeWorkspaceId)}
        workspaceId={activeWorkspaceId ?? undefined}
        workspaceName={activeWorkspaceName}
        workspaceConfig={activeWorkspaceConfig}
        onEditWorkspaceScripts={() => openActiveWorkspaceEditor('scripts')}
        onSaveWorkspaceCommand={saveActiveWorkspaceCommand}
        zoom={viewportZoom}
        viewMode={viewMode}
        splitOrientation={splitViewState.orientation}
        workspaceType={activeWorkspaceType}
        boardEnabled={boardEnabled}
        boardVisible={boardVisible}
        boardReviewCount={boardReviewCount}
        canSplitView={attachedTiles.length >= 2}
        sidebarCollapsed={sidebarHidden}
        onToggleSidebar={toggleSidebar}
        mainView={mainView}
        onToggleActivity={() => {
          agentsView.closeSessionDialog()
          setHomeOpen(false)
          setActivityOpen((value) => !value)
        }}
        readingMode={terminalReadingMode}
        agentProvider={activeWorkspaceConfig.agentProvider}
        agentUsage={agentUsage}
        hasWorkspacePanel={hasWorkspacePanel}
        workspacePanelOpen={workspacePanelVisible}
        onToggleWorkspacePanel={toggleWorkspacePanel}
        tileLauncher={{
          canCreateTerminal: Boolean(defaultProfile),
          canCreateAgent: Boolean(tileCreationSelectorProps.canCreateAgent),
          canCreateNote,
          canCreateBrowser,
          onCreateTerminal: () => {
            if (defaultProfile) revealCreatedTile(addTerminal(defaultProfile.id))
          },
          onCreateAgent: () => tileCreationSelectorProps.onCreateAgent?.(),
          onCreateNote: () => revealCreatedTile(addNote('rich')),
          onCreateBrowser: () => revealCreatedTile(addBrowser()),
        }}
        workspaceSwitcher={{
          workspaces: activeSidebarWorkspaces,
          activeWorkspaceId,
          sessions: agentsView.snapshot.sessions,
          onSelect: openActivityWorkspace,
          onOpenHome: openHome,
        }}
        onSetViewMode={selectViewMode}
        onFitToContent={() => getCanvasMethods()?.fitViewToContent()}
        onZoomToggle={handleZoomToggle}
        onOpenSettings={() => openSettings()}
        onOpenZenWorkspace={(workspaceId) => {
          if (workspaceId === activeWorkspaceId) return
          const workspace = workspaceMetadata.find((entry) => entry.id === workspaceId)
          if (!workspace) return
          goToWorkspaceTerminal(workspace, null)
        }}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Sidebar — below the native title bar */}
      <WorkspaceSidebar
        collapsed={sidebarHidden}
        header={{
          onCreateWorkspace: openCreateWorkspaceDialog,
          onOpenHome: openHome,
          onManageWorkspaces: () => setShowWorkspaceManager(true),
        }}
        workspaces={{
          hasWorkspaces: sidebarWorkspaces.length > 0,
          active: activeSidebarWorkspaces,
          sessionActiveIds: sessionActiveWorkspaceIds,
          expandedIds: expandedActiveWorkspaceIds,
          pendingDeactivationIds: pendingWorkspaceDeactivationIds,
          onToggleExpanded: toggleActiveWorkspaceExpanded,
          onSelect: (workspace) => {
            agentsView.closeSessionDialog()
            setActivityOpen(false)
            switchWorkspace(workspace)
          },
          onFocus: (workspace) => {
            agentsView.closeSessionDialog()
            setActivityOpen(false)
            recordWorkspaceSelection(workspace.id)
            void activateWorkspace(workspace, { activationMode: 'focus-last' })
          },
          onConfigure: openWorkspaceEditor,
          onDeactivate: (workspace) => void deactivateWorkspace(workspace),
        }}
        agents={{
          sessions: agentsView.snapshot.sessions,
          focusedTileId: focusedAgentTileId,
          menuTileId: tileMenu?.fromSidebar ? tileMenu.tileId : null,
          dragActive: draggedAgentTileId !== null,
          onOpen: openAgentSession,
          onFocusTerminal: focusAgentTerminal,
          canDrag: canDragAgentToSplit,
          onDragStart: startAgentDrag,
          canOpenMenu: canOpenAgentMenu,
          onOpenMenu: openAgentMenu,
        }}
        pickers={tileCreationPickers}
        footer={activeWorkspaceId && !homeOpen ? {
          remoteTerminalConfigured,
          remoteSshAvailable,
          selector: tileCreationSelectorProps,
          onCreateTerminal: (profileId) => revealCreatedTile(addTerminal(profileId)),
          onCreateRemoteTerminal: () => revealCreatedTile(addRemoteTerminal()),
          onCreateNote: (mode) => revealCreatedTile(addNote(mode)),
        } : null}
      />

      {/* Right side: content + bars */}
      <AgentTextSendContextProvider
        value={agentTextSendContext}
        className="flex min-w-0 flex-1 flex-col"
      >
        <AgentSessionTileContext.Provider value={agentSessionTileActions}>
        <UpdateBanner />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {activeWorkspaceId && (
            <div
              className={`${tilesHidden ? 'hidden' : 'flex'} relative min-w-0 flex-1 flex-col overflow-hidden`}
              aria-hidden={tilesHidden}
              inert={tilesHidden}
            >
              {viewMode === 'splitview' && (
                <Suspense fallback={<div className="h-full w-full" />}>
                  <SplitviewPanel
                    tiles={sortedTiles}
                    splitViewState={splitViewState}
                    attentionCounts={terminalAttentionCounts}
                    agentTitles={agentTitles}
                    onActivateTile={activateSplitTile}
                    onCloseTile={(panel, tileId) => {
                      void closeTileFromSplitview(panel, tileId)
                    }}
                    onEditTile={openTileEditor}
                    onFocusTile={focusTileInFullview}
                    onDuplicateTile={(panel, tile) => {
                      const duplicateId = duplicateTerminalTile(tile.id, { splitPanel: panel })
                      if (duplicateId) setFullviewActiveTileId(duplicateId)
                    }}
                    onRefreshTile={handleRefreshTile}
                    onToggleNotificationsMuted={toggleTileNotificationsMuted}
                    onMoveTile={moveTileToSplitPanel}
                    onFocusPanel={setSplitFocusedPanel}
                    onToggleLock={(tileId) => {
                      const tile = tiles.find((entry) => entry.id === tileId)
                      if (!tile) return
                      updateTile(tileId, { locked: !tile.locked })
                    }}
                  />
                </Suspense>
              )}

              <div className="relative min-h-0 flex-1">
                {viewMode === 'board' && boardEnabled && boardVisible ? (
                  <Suspense fallback={<div className="h-full w-full" />}>
                    <BoardView
                      workspaceId={activeWorkspaceId}
                      board={boardState}
                      onClose={closeBoard}
                      onCreateTask={handleCreateBoardTask}
                      onUpdateTask={updateBoardTask}
                      onAddNote={addBoardNote}
                      onDeleteBacklogTask={deleteBacklogBoardTask}
                      onApproveReviewTask={approveReviewBoardTask}
                      onRejectReviewTask={rejectReviewBoardTask}
                    />
                  </Suspense>
                ) : activeWorkspaceType === 'grid' && viewMode === 'gridview' ? (
                  <Suspense fallback={<div className="h-full w-full" />}>
                    <GridView
                      key={activeWorkspaceId}
                      workspaceId={activeWorkspaceId}
                      workspaceConfig={activeWorkspaceConfig}
                      rootNode={gridViewState.rootNode}
                      tiles={attachedTiles}
                      tileRefreshKeys={tileRefreshKeys}
                      focusedTileId={focusedTileId}
                      agentTitles={agentTitles}
                      onFocusTile={(tileId) => {
                        focusTile(tileId)
                        selectTiles([tileId])
                      }}
                      onUpdateTile={updateTile}
                      onSetRootNode={(rootNode) => setGridViewState({ rootNode })}
                      onConfigureTile={(tile, trigger) => openTileConfigurationMenu(tile.id, trigger)}
                      onFocusTileInView={focusTileInFullview}
                      onDetachTile={detachTile}
                      onCloseTile={deleteTile}
                      onOpenBrowserTile={(url) => addBrowser(url)}
                      onOpenFileTile={openFileTile}
                      tileCreationSelectorProps={tileCreationSelectorProps}
                      workspaceRootPath={workspaceRootPath}
                    />
                  </Suspense>
                ) : (
                  <Canvas
                    key={activeWorkspaceId}
                    workspaceId={activeWorkspaceId}
                    workspaceConfig={activeWorkspaceConfig}
                    tileCreationSelectorProps={tileCreationSelectorProps}
                    profiles={availableProfiles}
                    onCreateTerminal={(profileId) => revealCreatedTile(addTerminal(profileId))}
                    onCreateRichNote={() => revealCreatedTile(addNote('rich'))}
                    onCreateMarkdownNote={() => revealCreatedTile(addNote('markdown'))}
                    onCreateBrowser={() => revealCreatedTile(addBrowser())}
                    onCreateTimer={() => useZenStore.getState().setMenuOpen(true)}
                    onOpenBrowserTile={(url) => addBrowser(url)}
                    onOpenFileTile={openFileTile}
                    canCreateNote={canCreateNote}
                    canCreateBrowser={canCreateBrowser}
                    canCreateTimer={canCreateTimer}
                    onDeleteTile={deleteTile}
                    onConfigureTile={(tile, x, y) => {
                      setTileMenu({ tileId: tile.id, x, y })
                    }}
                    onFocusTileInView={focusTileInFullview}
                    onDetachTile={detachTile}
                    tileRefreshKeys={tileRefreshKeys}
                    viewMode={viewMode}
                    fullviewActiveTileId={fullviewActiveTileId}
                    splitViewState={splitViewState}
                    splitOrientation={splitViewState.orientation}
                    onFocusSplitPanel={setSplitFocusedPanel}
                    workspaceRootPath={workspaceRootPath}
                  />
                )}
              </div>
              {draggedAgentTileId
                && attachedTiles.some((tile) => tile.id === draggedAgentTileId)
                && canDropTileInSplit(viewMode, draggedAgentTileId, fullviewActiveTileId) && (
                <SplitDropOverlay
                  orientation={splitViewState.orientation}
                  onDropInPanel={dropAgentInSplitPanel}
                  onCancel={clearDraggedAgentTile}
                />
              )}
            </div>
          )}
          {mainView === 'activity' && (
            <Suspense fallback={<div className="h-full w-full" />}>
              <WorkspaceActivityScreen
                sessionActiveWorkspaceIds={sessionActiveWorkspaceIds}
                agentUsage={agentUsage}
                workspaces={workspaceMetadata}
                onOpenWorkspace={openActivityWorkspace}
                onGoToTerminal={goToWorkspaceTerminal}
                onOpenSettings={openSettings}
                agents={agentSettings}
              />
            </Suspense>
          )}
          {mainView === 'home' && (
            <WorkspaceHome
              workspaces={sidebarWorkspaces}
              activeWorkspaceIds={sessionActiveWorkspaceIds}
              onSelectWorkspace={selectWorkspaceFromHome}
              onCreateWorkspace={openCreateWorkspaceDialog}
            />
          )}
          {activeWorkspaceId && hasWorkspacePanel && (
            // Outside the tile wrapper so it stays visible beside the Agents view.
            // Stays mounted while hidden so it keeps its selected tab.
            <div
              className={`${workspacePanelShown ? 'flex' : 'hidden'} min-h-0 shrink-0`}
              aria-hidden={!workspacePanelShown}
              inert={!workspacePanelShown}
            >
              <WorkspacePanel
                rootPath={workspaceRootPath}
                workspaceId={activeWorkspaceId}
                sourceControlRepositoryPaths={activeWorkspaceConfig.sourceControlRepositoryPaths}
                sourceControlViewMode={activeWorkspaceConfig.sourceControlViewMode}
                onWorkspaceUpdated={handleWorkspaceConfigUpdated}
                activeFilePath={activeFilePath}
                onOpenFile={openFileTile}
                onEntryRenamed={handleExplorerEntryRenamed}
                onEntryTrashed={handleExplorerEntryTrashed}
                onOpenDiff={(repositoryPath, change, staged) => {
                  const path = repositoryPath === '.' ? change.path : `${repositoryPath}/${change.path}`
                  void openFileTile(path, { diff: { repositoryPath, path: change.path, originalPath: change.originalPath, staged } }).catch((error: unknown) => {
                    console.error('[App] Failed to open Git diff tile:', error)
                  })
                }}
                onOpenCommitDiff={(repositoryPath, commit, change) => {
                  const path = repositoryPath === '.' ? change.path : `${repositoryPath}/${change.path}`
                  void openFileTile(path, { diff: { repositoryPath, path: change.path, originalPath: change.originalPath, staged: false, commit: commit.shortHash } }).catch((error: unknown) => {
                    console.error('[App] Failed to open Git commit diff tile:', error)
                  })
                }}
                agentProvider={agentsView.effectiveProvider}
                agentProviders={activeWorkspaceConfig.agentProviders}
                tiles={tiles}
                onFocusTile={focusAgentTile}
                onOpenAgentsSession={focusAgentTile}
                requestConfirm={requestConfirm}
                onResumeInTile={resumeHistoryInTile}
                onOpenWorkspaceSettings={openActiveWorkspaceEditor}
              />
            </div>
          )}
        </div>
        </AgentSessionTileContext.Provider>
      </AgentTextSendContextProvider>
      </div>

      {/* Settings panel */}
      {hasOpenedSettings && (
        <Suspense fallback={null}>
          <SettingsPanel
            open={showSettings}
            initialSection={settingsSection}
            onClose={() => setShowSettings(false)}
            onOpenJsonEditor={() => {
              setShowSettings(false)
              setShowJsonEditor(true)
            }}
          />
        </Suspense>
      )}
      {workspaceMetadata.length > 0 && hasOpenedCommandPalette && (
        <Suspense fallback={null}>
          <CommandPalette
            open={agentsView.commandPaletteStep === 'palette'}
            workspaces={sidebarWorkspaces}
            activeWorkspaceId={activeWorkspaceId}
            sessions={agentsView.snapshot.sessions}
            actions={commandPaletteActions}
            newSessionDetail={commandPaletteNewSessionDetail}
            newSessionShortcut={newAgentSessionShortcut}
            searchFiles={commandPaletteSearchFiles}
            canOpenSessionInSplit={canOpenSessionInSplit}
            getSessionActions={getSessionActions}
            focusRequestId={agentsView.sessionDialogFocusRequestId}
            onClose={agentsView.closeSessionDialog}
            onNewSession={openNewSessionFromPalette}
            onOpenSession={openCommandPaletteSession}
            onOpenWorkspace={selectWorkspaceFromHome}
            onOpenFile={openFileFromCommandPalette}
            onRunAction={runCommandPaletteAction}
          />
        </Suspense>
      )}
      {workspaceMetadata.length > 0 && hasOpenedAgentSessionDialog && (
        <Suspense fallback={null}>
          <AgentSessionDialog
            open={agentsView.commandPaletteStep === 'new-session'}
            workspaces={agentSessionWorkspaces}
            initialWorkspaceId={agentsView.sessionDialogInitialWorkspaceId}
            initialPrompt={agentsView.sessionDialogInitialPrompt}
            agents={agentSettings}
            bots={bots}
            focusRequestId={agentsView.sessionDialogFocusRequestId}
            onClose={agentsView.closeSessionDialog}
            onCreated={handleAgentSessionCreated}
            onBack={agentsView.sessionDialogFromPalette ? agentsView.backToPalette : undefined}
          />
        </Suspense>
      )}
      <BotCallConfirmHost />
      {hasOpenedJsonEditor && (
        <Suspense fallback={null}>
          <RawJsonEditor
            open={showJsonEditor}
            workspaceId={activeWorkspaceId}
            workspaceType={activeWorkspaceType}
            state={activeWorkspaceId ? (activeWorkspaceType === 'grid' ? currentGridState : currentCanvasState) : null}
            onClose={() => setShowJsonEditor(false)}
            onApply={(state) => {
              if (activeWorkspaceType === 'grid') {
                restoreGridWorkspaceState(activeWorkspaceId, activeWorkspaceName, activeWorkspaceConfig, state as GridWorkspaceState)
              } else {
                restoreWorkspaceState(activeWorkspaceId, activeWorkspaceName, activeWorkspaceConfig, state as CanvasState)
              }
              if (activeWorkspaceId) {
                window.electron.canvas.save(activeWorkspaceId, state, activeWorkspaceType)
              }
            }}
          />
        </Suspense>
      )}
      {tileMenu && activeTileMenu && (
        <ContextMenu
          x={tileMenu.x}
          y={tileMenu.y}
          items={tileMenuItems}
          onClose={() => setTileMenu(null)}
        />
      )}
      {zenSummary && (
        <ZenSummaryDialog
          summary={zenSummary}
          workspaceName={(workspaceId) => workspaceMetadata.find((entry) => entry.id === workspaceId)?.name ?? null}
          onOpenAlert={(alert) => {
            useZenStore.getState().dismissSummary()
            if (!alert.workspaceId) return
            if (alert.surface === 'agents-view') {
              openAgentsViewSession(alert.workspaceId, alert.tileId)
              return
            }
            const workspace = workspaceMetadata.find((entry) => entry.id === alert.workspaceId)
            if (!workspace) return
            goToWorkspaceTerminal(workspace, alert.tileId)
          }}
          onClose={() => useZenStore.getState().dismissSummary()}
        />
      )}
      <AppDialogHost />
      <WorkspaceDialog
        request={workspaceEditor?.request ?? null}
        allowCustomScripts
        onCancel={() => {
          if (workspaceEditor?.request.canCancel === false) return
          setWorkspaceEditor(null)
        }}
        onConfirm={handleConfirmWorkspaceEditor}
      />
      {hasOpenedWorkspaceManager && (
        <Suspense fallback={null}>
          <WorkspaceManagementDialog
            open={showWorkspaceManager}
            workspaces={workspaceMetadata}
            onCancel={() => setShowWorkspaceManager(false)}
            onSave={handleSaveWorkspaceManagement}
          />
        </Suspense>
      )}
      {hasOpenedTileEditor && (
        <Suspense fallback={null}>
          <TileEditorDialog
            request={tileEditor?.request ?? null}
            onCancel={() => setTileEditor(null)}
            onConfirm={handleConfirmTileEditor}
          />
        </Suspense>
      )}
    </div>
  )
}

export default function App(): React.ReactElement {
  const rendererMode = new URLSearchParams(window.location.search).get('mode')

  return (
    <TerminalRuntimeProvider>
      {rendererMode === 'floating-tile' ? <FloatingTileWindow /> : <AppContent />}
    </TerminalRuntimeProvider>
  )
}
