import type { CanvasState, GridWorkspaceState } from '@shared/types'
import type { useCanvasStore } from '../store/canvasStore'
import { stripAgentSessionTilesFromCanvasState, stripAgentSessionTilesFromGridState } from './agentSessionTiles'
import { DEFAULT_SPLIT_ORIENTATION } from './splitViewState'

export function createEmptyCanvasState(): CanvasState {
  return {
    tiles: [],
    viewport: { tx: 0, ty: 0, zoom: 1 },
    nextZIndex: 1,
    focusedTileId: null,
    viewMode: 'fullview',
    fullviewActiveTileId: null,
    boardVisible: true,
    splitViewState: {
      leftTileIds: [],
      rightTileIds: [],
      activeLeftTileId: null,
      activeRightTileId: null,
      focusedPanel: 'left',
      orientation: DEFAULT_SPLIT_ORIENTATION,
    },
  }
}

type CanvasSnapshotSource = Pick<
  ReturnType<typeof useCanvasStore.getState>,
  'tiles' | 'viewport' | 'nextZIndex' | 'focusedTileId' | 'viewMode' | 'fullviewActiveTileId' | 'boardVisible' | 'splitViewState'
>
type GridSnapshotSource = Pick<ReturnType<typeof useCanvasStore.getState>, 'tiles' | 'nextZIndex' | 'focusedTileId' | 'viewMode' | 'fullviewActiveTileId' | 'boardVisible' | 'gridViewState' | 'splitViewState'>

// Temporary agent session tiles live only while their session runs, so they are never saved.
export function createCanvasSnapshot(source: CanvasSnapshotSource): CanvasState {
  return stripAgentSessionTilesFromCanvasState({
    tiles: source.tiles.map((tile) => ({ ...tile })),
    viewport: { ...source.viewport },
    nextZIndex: source.nextZIndex,
    focusedTileId: source.focusedTileId,
    viewMode: source.viewMode,
    fullviewActiveTileId: source.fullviewActiveTileId,
    boardVisible: source.boardVisible,
    splitViewState: {
      ...source.splitViewState,
      leftTileIds: [...source.splitViewState.leftTileIds],
      rightTileIds: [...source.splitViewState.rightTileIds],
    },
  })
}

export function createGridSnapshot(source: GridSnapshotSource): GridWorkspaceState {
  return stripAgentSessionTilesFromGridState({
    tiles: source.tiles.map((tile) => ({ ...tile })),
    nextZIndex: source.nextZIndex,
    focusedTileId: source.focusedTileId,
    viewMode: source.viewMode === 'fullview' || source.viewMode === 'splitview' ? source.viewMode : 'gridview',
    splitViewState: {
      ...source.splitViewState,
      leftTileIds: [...source.splitViewState.leftTileIds],
      rightTileIds: [...source.splitViewState.rightTileIds],
    },
    fullviewActiveTileId: source.fullviewActiveTileId,
    boardVisible: source.boardVisible,
    gridViewState: {
      rootNode: source.gridViewState.rootNode ? JSON.parse(JSON.stringify(source.gridViewState.rootNode)) as GridWorkspaceState['gridViewState']['rootNode'] : null,
    },
  })
}
