import { useCallback, useEffect, useRef } from 'react'
import { UNSAVED_CHANGES_ERROR, type WorkspaceType } from '@shared/types'
import { useCanvasStore } from '../store/canvasStore'
import { hasUnsavedChanges } from './useUnsavedChanges'
import { windowBufferRegistry } from '../utils/windowBufferRegistry'
import { createCanvasSnapshot, createGridSnapshot } from '../utils/workspaceSnapshot'

export interface WorkspaceAutosave {
  /** Writes what the store holds now as the file of `workspaceId`. */
  saveToDisk: (workspaceId: string, workspaceType?: WorkspaceType) => Promise<void>
  /** Cancels the pending save. Returns true when there was one. */
  clearAutosave: () => boolean
  /** Call it right before a change of the store that must not be saved back. */
  skipNextAutosave: () => void
}

/** Saves the active workspace as it changes and before the window closes. */
export function useWorkspaceAutosave(): WorkspaceAutosave {
  const tiles = useCanvasStore((s) => s.tiles)
  const nextZIndex = useCanvasStore((s) => s.nextZIndex)
  const viewMode = useCanvasStore((s) => s.viewMode)
  const fullviewActiveTileId = useCanvasStore((s) => s.fullviewActiveTileId)
  const splitViewState = useCanvasStore((s) => s.splitViewState)
  const gridViewState = useCanvasStore((s) => s.gridViewState)
  const activeWorkspaceId = useCanvasStore((s) => s.activeWorkspaceId)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const skipNextAutosaveRef = useRef(false)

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

  const skipNextAutosave = useCallback(() => {
    skipNextAutosaveRef.current = true
  }, [])

  useEffect(() => window.electron.window.onClosePreparationRequest(async ({ phase, discardUnsavedChanges }) => {
    if (phase === 'flush') {
      // The main process asks the user, and repeats the request when they discard the changes.
      if (!discardUnsavedChanges && hasUnsavedChanges()) throw new Error(UNSAVED_CHANGES_ERROR)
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

  return { saveToDisk, clearAutosave, skipNextAutosave }
}
