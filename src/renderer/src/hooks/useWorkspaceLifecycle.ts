import { useCallback, useRef } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import { createEmptyGridWorkspaceState, normalizeGridWorkspaceState } from '@shared/gridWorkspaceState'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import type {
  AgentActiveSessionSnapshot,
  BoardState,
  CanvasState,
  GridWorkspaceState,
  ViewMode,
  Workspace,
  WorkspaceConfig,
  WorkspaceMetadata,
  WorkspaceType,
} from '@shared/types'
import { createDefaultAgentProvidersConfig } from '@shared/workspaceConfig'
import {
  reconcileCanvasStateWithSharedTiles,
  reconcileGridStateWithSharedTiles,
} from '@shared/workspaceTypeSwitch'
import { useCanvasStore } from '../store/canvasStore'
import { isAgentSessionTile } from '../utils/agentSessionTiles'
import { normalizeCanvasStateForJson } from '../utils/canvasStateNormalization'
import { pruneWorkspaceTerminalRuntimes, type TerminalRuntimeCleanupRegistry } from '../utils/terminalRuntimeCleanup'
import { sumTerminalAttentionCounts } from '../utils/workspaceAttention'
import { resolveWorkspaceFocusTarget } from '../utils/workspaceFocus'
import { createEmptyCanvasState } from '../utils/workspaceSnapshot'
import { useWorkspaceAutosave } from './useWorkspaceAutosave'

// A factory, so every reset gets its own objects.
function createEmptyWorkspaceConfig(): WorkspaceConfig {
  return {
    type: 'canvas',
    workspacePanelOpen: true,
    sourceControlViewMode: 'list',
    sourceControlRepositoryPaths: [],
    agentProviders: createDefaultAgentProvidersConfig(),
  }
}

type WorkspaceActivationOptions = {
  persistCurrent?: boolean
  updateMain?: boolean
  activationMode?: 'focus-last'
}

export type WorkspaceRuntimeRegistry = TerminalRuntimeCleanupRegistry & {
  listTargets: () => TerminalSessionTarget[]
}

/**
 * Pass stable values: `activateWorkspace` depends on them, and the startup load runs again, dropping
 * unsaved tiles, when it or `resetWorkspaceStore` changes identity. Only `closePanels` may change.
 */
interface UseWorkspaceLifecycleOptions {
  registry: WorkspaceRuntimeRegistry
  updateWorkspaceAttentionCount: (workspaceId: string, count: number) => void
  clearWorkspaceAttentionCount: (workspaceId: string) => void
  setBoardState: (board: BoardState) => void
  resetBoard: () => void
  resetFloatingRestore: () => void
  setHomeOpen: (open: boolean) => void
  markWorkspaceSessionActive: (workspaceId: string) => void
  setExpandedActiveWorkspaceIds: Dispatch<SetStateAction<Set<string>>>
  setWorkspaceMetadata: Dispatch<SetStateAction<WorkspaceMetadata[]>>
  /** Read through a ref so activateWorkspace stays stable while sessions change. */
  agentSessionSnapshotRef: RefObject<Pick<AgentActiveSessionSnapshot, 'sessions'>>
  /** Closes what only makes sense with a workspace on screen. */
  closePanels: () => void
}

/** Loading, unloading and retyping the active workspace, plus its autosave. */
export function useWorkspaceLifecycle({
  registry,
  updateWorkspaceAttentionCount,
  clearWorkspaceAttentionCount,
  setBoardState,
  resetBoard,
  resetFloatingRestore,
  setHomeOpen,
  markWorkspaceSessionActive,
  setExpandedActiveWorkspaceIds,
  setWorkspaceMetadata,
  agentSessionSnapshotRef,
  closePanels,
}: UseWorkspaceLifecycleOptions) {
  const { saveToDisk, clearAutosave, skipNextAutosave } = useWorkspaceAutosave()
  const focusTile = useCanvasStore((s) => s.focusTile)
  const selectTiles = useCanvasStore((s) => s.selectTiles)
  const setFullviewActiveTileId = useCanvasStore((s) => s.setFullviewActiveTileId)
  const setViewMode = useCanvasStore((s) => s.setViewMode)
  const setWorkspace = useCanvasStore((s) => s.setWorkspace)
  const restoreState = useCanvasStore((s) => s.restoreState)
  const restoreWorkspaceState = useCanvasStore((s) => s.restoreWorkspaceState)
  const restoreGridWorkspaceState = useCanvasStore((s) => s.restoreGridWorkspaceState)
  const workspaceTransitionRef = useRef(0)

  // Leaves the store without a workspace. The skip flag must be set before the store changes.
  const resetWorkspaceStore = useCallback(() => {
    skipNextAutosave()
    setWorkspace('', '', createEmptyWorkspaceConfig())
    restoreState(createEmptyCanvasState())
  }, [restoreState, setWorkspace, skipNextAutosave])

  /** Takes over saved settings. Another workspace may be on screen by the time they arrive. */
  const applyWorkspaceConfig = useCallback((updated: Pick<Workspace, 'id' | 'name' | 'config'>) => {
    // setWorkspace keeps the tiles: with another workspace on screen, its tiles would be saved as this one's.
    if (useCanvasStore.getState().activeWorkspaceId === updated.id) {
      setWorkspace(updated.id, updated.name, updated.config)
    }
    setWorkspaceMetadata((current) => current.map((workspace) => (
      workspace.id === updated.id
        ? { ...workspace, name: updated.name, config: updated.config }
        : workspace
    )))
  }, [setWorkspace, setWorkspaceMetadata])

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

    skipNextAutosave()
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
  }, [agentSessionSnapshotRef, clearAutosave, clearWorkspaceAttentionCount, focusTile, markWorkspaceSessionActive, registry, restoreGridWorkspaceState, restoreWorkspaceState, saveToDisk, selectTiles, setBoardState, setExpandedActiveWorkspaceIds, setFullviewActiveTileId, setHomeOpen, setViewMode, skipNextAutosave, updateWorkspaceAttentionCount])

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
    closePanels()
    setHomeOpen(true)
    return true
  }, [clearAutosave, closePanels, resetBoard, resetFloatingRestore, resetWorkspaceStore, saveToDisk, setHomeOpen])

  const switchWorkspaceType = useCallback(async (nextType: WorkspaceType, nextViewMode?: ViewMode) => {
    const state = useCanvasStore.getState()
    const workspaceId = state.activeWorkspaceId
    const currentType = state.activeWorkspaceConfig.type
    if (!workspaceId || currentType === nextType) return

    clearAutosave()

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

    // The user may have moved to another workspace meanwhile: the new type is saved, the screen is left alone.
    const currentState = useCanvasStore.getState()
    const stillOnScreen = currentState.activeWorkspaceId === workspaceId
    // While it is on screen, take the tiles as they are now, with the changes made during the waits above.
    const { tiles, boardVisible } = stillOnScreen ? currentState : state
    // Session tiles come back from the running sessions once the new type is active.
    const sharedTiles = tiles
      .filter((tile) => !isAgentSessionTile(tile))
      .map((tile) => ({ ...tile }))
    if (stillOnScreen) skipNextAutosave()

    if (nextType === 'grid') {
      const nextState = reconcileGridStateWithSharedTiles(targetRawState as GridWorkspaceState | null, sharedTiles, boardVisible)
      const restoredState: GridWorkspaceState = {
        ...nextState,
        viewMode: nextViewMode === 'fullview' ? 'fullview' : 'gridview',
      }
      if (stillOnScreen) restoreGridWorkspaceState(workspaceId, updatedWorkspace.name, restoredConfig, restoredState)
      await window.electron.canvas.save(workspaceId, restoredState, nextType)
      return
    }

    const nextState = reconcileCanvasStateWithSharedTiles(targetRawState as CanvasState | null, sharedTiles, boardVisible)
    const restoredState: CanvasState = {
      ...nextState,
      viewMode: nextViewMode === 'fullview' || nextViewMode === 'splitview' || nextViewMode === 'board'
        ? nextViewMode
        : 'canvas',
    }
    if (stillOnScreen) restoreWorkspaceState(workspaceId, updatedWorkspace.name, restoredConfig, restoredState)
    await window.electron.canvas.save(workspaceId, restoredState, nextType)
  }, [clearAutosave, restoreGridWorkspaceState, restoreWorkspaceState, saveToDisk, setWorkspaceMetadata, skipNextAutosave])

  return {
    saveToDisk,
    clearAutosave,
    resetWorkspaceStore,
    applyWorkspaceConfig,
    activateWorkspace,
    unloadActiveWorkspace,
    switchWorkspaceType,
  }
}
