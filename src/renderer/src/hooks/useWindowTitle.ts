import { useEffect, useMemo } from 'react'
import { useCanvasStore } from '../store/canvasStore'
import { getActiveWindowTitle, getVisibleActiveTileId } from '../utils/windowTitle'

/** Keeps the native window title in step with the tile the user is looking at. */
export function useWindowTitle(agentTitles: Record<string, string>): void {
  const tiles = useCanvasStore((s) => s.tiles)
  const viewMode = useCanvasStore((s) => s.viewMode)
  const focusedTileId = useCanvasStore((s) => s.focusedTileId)
  const fullviewActiveTileId = useCanvasStore((s) => s.fullviewActiveTileId)
  const splitViewState = useCanvasStore((s) => s.splitViewState)
  const activeWorkspaceName = useCanvasStore((s) => s.activeWorkspaceName)

  const windowTitleTileId = getVisibleActiveTileId({ tiles, viewMode, focusedTileId, fullviewActiveTileId, splitViewState })
  const windowTitleTerminalTitle = useCanvasStore((s) => (
    windowTitleTileId ? s.terminalTitles[windowTitleTileId] : undefined
  ))
  const windowTitleTerminalTitles = useMemo(
    () => windowTitleTileId && windowTitleTerminalTitle
      ? { [windowTitleTileId]: windowTitleTerminalTitle }
      : {},
    [windowTitleTerminalTitle, windowTitleTileId],
  )

  const windowTitle = useMemo(() => getActiveWindowTitle({
    tiles,
    terminalTitles: windowTitleTerminalTitles,
    activeWorkspaceName,
    viewMode,
    focusedTileId,
    fullviewActiveTileId,
    splitViewState,
    agentTitles,
  }), [activeWorkspaceName, agentTitles, focusedTileId, fullviewActiveTileId, splitViewState, tiles, viewMode, windowTitleTerminalTitles])

  useEffect(() => {
    void window.electron.window.setTitle(windowTitle)
  }, [windowTitle])
}
