import assert from 'node:assert/strict'
import test from 'node:test'
import type { TileState } from '@shared/types'
import { createCanvasSnapshot, createEmptyCanvasState, createGridSnapshot } from './workspaceSnapshot'

function tile(id: string, overrides: Partial<TileState> = {}): TileState {
  return { id, type: 'terminal', x: 0, y: 0, width: 900, height: 400, zIndex: 1, ...overrides }
}

function sessionTile(id: string): TileState {
  return tile(id, { agent: { provider: 'claude', sessionId: 'session-a', surface: 'agents-view' } })
}

function source(overrides: Partial<Parameters<typeof createGridSnapshot>[0]> = {}) {
  return {
    tiles: [tile('a'), tile('b')],
    viewport: { tx: 10, ty: 20, zoom: 2 },
    nextZIndex: 5,
    focusedTileId: 'a',
    viewMode: 'splitview' as const,
    fullviewActiveTileId: 'b',
    boardVisible: false,
    splitViewState: {
      leftTileIds: ['a'],
      rightTileIds: ['b'],
      activeLeftTileId: 'a',
      activeRightTileId: 'b',
      focusedPanel: 'right' as const,
      orientation: 'horizontal' as const,
    },
    gridViewState: {
      rootNode: {
        id: 'split-1',
        type: 'split' as const,
        direction: 'row' as const,
        children: [
          { id: 'leaf-a', type: 'leaf' as const, tileId: 'a' },
          { id: 'leaf-b', type: 'leaf' as const, tileId: 'b' },
        ],
        sizes: [0.5, 0.5],
      },
    },
    ...overrides,
  }
}

test('creates a new empty canvas state on every call', () => {
  const first = createEmptyCanvasState()
  first.tiles.push(tile('a'))
  first.splitViewState?.leftTileIds.push('a')

  assert.deepEqual(createEmptyCanvasState(), {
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
      orientation: 'vertical',
    },
  })
})

test('snapshots the canvas without sharing tiles, viewport or split arrays', () => {
  const state = source()
  const snapshot = createCanvasSnapshot(state)
  const { gridViewState: _gridViewState, ...expected } = source()
  assert.deepEqual(snapshot, expected)

  snapshot.tiles[0].x = 100
  snapshot.viewport.zoom = 4
  snapshot.splitViewState?.leftTileIds.push('c')
  snapshot.splitViewState?.rightTileIds.push('c')

  assert.deepEqual(state, source())
})

test('snapshots the grid without sharing tiles, split arrays or the layout tree', () => {
  const state = source()
  const snapshot = createGridSnapshot(state)
  const { viewport: _viewport, ...expected } = source()
  assert.deepEqual(snapshot, expected)

  snapshot.tiles[0].x = 100
  snapshot.splitViewState?.leftTileIds.push('c')
  snapshot.splitViewState?.rightTileIds.push('c')
  const root = snapshot.gridViewState.rootNode
  assert.equal(root?.type, 'split')
  if (root?.type === 'split') {
    root.sizes[0] = 1
    root.children.pop()
  }

  assert.deepEqual(state, source())
  assert.equal(createGridSnapshot(source({ gridViewState: { rootNode: null } })).gridViewState.rootNode, null)
})

test('keeps only fullview and splitview as grid view modes', () => {
  assert.equal(createGridSnapshot(source({ viewMode: 'fullview' })).viewMode, 'fullview')
  assert.equal(createGridSnapshot(source({ viewMode: 'splitview' })).viewMode, 'splitview')
  for (const viewMode of ['gridview', 'canvas', 'board'] as const) {
    assert.equal(createGridSnapshot(source({ viewMode })).viewMode, 'gridview')
  }
})

test('never saves temporary agent session tiles', () => {
  const state = source({
    tiles: [tile('a'), sessionTile('b')],
    focusedTileId: 'b',
  })

  for (const snapshot of [createCanvasSnapshot(state), createGridSnapshot(state)]) {
    assert.deepEqual(snapshot.tiles.map(({ id }) => id), ['a'])
    assert.equal(snapshot.focusedTileId, null)
    assert.equal(snapshot.fullviewActiveTileId, null)
    assert.deepEqual(snapshot.splitViewState?.rightTileIds, [])
    assert.equal(snapshot.splitViewState?.activeRightTileId, null)
  }
  assert.equal(JSON.stringify(createGridSnapshot(state).gridViewState).includes('"tileId":"b"'), false)
})
