import assert from 'node:assert/strict'
import test from 'node:test'
import {
  areSplitViewStatesEqual,
  buildInitialSplitViewState,
  canDropTileInSplit,
  normalizeSplitOrientation,
  normalizeSplitViewForTiles,
  placeTileBeside,
  placeTilesSideBySide,
  showTileInSplitPanel,
  toggleSplitOrientation,
} from './splitViewState'
import type { SplitViewState, TileState } from '@shared/types'

const verticalState: SplitViewState = {
  leftTileIds: ['terminal-1'],
  rightTileIds: ['terminal-2'],
  activeLeftTileId: 'terminal-1',
  activeRightTileId: 'terminal-2',
  focusedPanel: 'right',
  orientation: 'vertical',
}

if (normalizeSplitOrientation(undefined) !== 'vertical') {
  throw new Error('missing split orientation must default to vertical')
}

if (normalizeSplitOrientation('horizontal') !== 'horizontal') {
  throw new Error('horizontal split orientation must be accepted')
}

if (normalizeSplitOrientation('diagonal') !== 'vertical') {
  throw new Error('invalid split orientation must default to vertical')
}

if (toggleSplitOrientation(verticalState.orientation) !== 'horizontal') {
  throw new Error('vertical split orientation must toggle to horizontal')
}

if (toggleSplitOrientation('horizontal') !== 'vertical') {
  throw new Error('horizontal split orientation must toggle to vertical')
}

const sideBySide = placeTilesSideBySide(
  { ...verticalState, leftTileIds: ['terminal-2', 'note-1'], rightTileIds: ['terminal-1'], focusedPanel: 'left' },
  'terminal-1',
  'agent-1',
)

if (sideBySide.leftTileIds.join(',') !== 'terminal-1,terminal-2,note-1') {
  throw new Error('side-by-side placement must put the left tile first and keep other left tabs')
}

if (sideBySide.rightTileIds.join(',') !== 'agent-1') {
  throw new Error('side-by-side placement must move the left tile out of the right panel')
}

if (sideBySide.activeLeftTileId !== 'terminal-1' || sideBySide.activeRightTileId !== 'agent-1' || sideBySide.focusedPanel !== 'right') {
  throw new Error('side-by-side placement must activate both tiles and focus the right panel')
}

if (!canDropTileInSplit('splitview', 'agent-1', 'terminal-1')) {
  throw new Error('split view must accept any tile drop')
}

if (!canDropTileInSplit('splitview', 'agent-1', null)) {
  throw new Error('split view must accept a tile drop without an active fullview tile')
}

if (canDropTileInSplit('fullview', 'terminal-1', 'terminal-1')) {
  throw new Error('focus view must reject the tile already shown')
}

if (canDropTileInSplit('fullview', 'agent-1', null)) {
  throw new Error('focus view must reject a drop without an active tile to pair with')
}

if (!canDropTileInSplit('fullview', 'agent-1', 'terminal-1')) {
  throw new Error('focus view must accept a different tile to pair with')
}

if (canDropTileInSplit('gridview', 'agent-1', 'terminal-1') || canDropTileInSplit('canvas', 'agent-1', 'terminal-1')) {
  throw new Error('only focus and split views can accept tile drops')
}

const besideLeft = placeTileBeside(verticalState, 'agent-1', 'terminal-2', 'left')

if (besideLeft.activeLeftTileId !== 'agent-1' || besideLeft.activeRightTileId !== 'terminal-2') {
  throw new Error('left placement must put the tile in the left panel opposite the given tile')
}

if (besideLeft.focusedPanel !== 'left' || besideLeft.orientation !== 'vertical') {
  throw new Error('left placement must focus the left panel and keep the orientation')
}

const besideRight = placeTileBeside(verticalState, 'agent-1', 'terminal-1', 'right')

if (besideRight.activeLeftTileId !== 'terminal-1' || besideRight.activeRightTileId !== 'agent-1') {
  throw new Error('right placement must put the tile in the right panel opposite the given tile')
}

if (besideRight.focusedPanel !== 'right') {
  throw new Error('right placement must focus the right panel')
}

const alreadyInPanel = showTileInSplitPanel({
  ...verticalState,
  leftTileIds: ['terminal-1', 'note-1'],
  rightTileIds: ['terminal-2'],
  activeLeftTileId: 'terminal-1',
}, 'note-1', 'left')

if (alreadyInPanel.leftTileIds.join(',') !== 'note-1,terminal-1' || alreadyInPanel.activeLeftTileId !== 'note-1') {
  throw new Error('showing a tile already in the panel must move it to the front and activate it')
}

if (alreadyInPanel.rightTileIds.join(',') !== 'terminal-2' || alreadyInPanel.activeRightTileId !== 'terminal-2') {
  throw new Error('showing a tile already in the panel must not change the other panel')
}

if (alreadyInPanel.focusedPanel !== 'left') {
  throw new Error('showing a tile must focus its panel')
}

const movedFromOtherPanel = showTileInSplitPanel({
  ...verticalState,
  leftTileIds: ['terminal-1'],
  rightTileIds: ['terminal-2', 'agent-1'],
  activeLeftTileId: 'terminal-1',
  activeRightTileId: 'agent-1',
}, 'terminal-2', 'left')

if (movedFromOtherPanel.leftTileIds.join(',') !== 'terminal-2,terminal-1' || movedFromOtherPanel.activeLeftTileId !== 'terminal-2') {
  throw new Error('showing a tile from the other panel must move it to the front and activate it')
}

if (movedFromOtherPanel.rightTileIds.join(',') !== 'agent-1' || movedFromOtherPanel.activeRightTileId !== 'agent-1') {
  throw new Error('showing the active tile of the other panel must activate the first remaining tile')
}

if (movedFromOtherPanel.focusedPanel !== 'left') {
  throw new Error('showing a tile from the other panel must focus its panel')
}

const swapped = showTileInSplitPanel(verticalState, 'terminal-2', 'left')

if (swapped.leftTileIds.join(',') !== 'terminal-2' || swapped.rightTileIds.join(',') !== 'terminal-1') {
  throw new Error('showing a lone tile from the other panel must trade places with the active tile')
}

if (swapped.activeLeftTileId !== 'terminal-2' || swapped.activeRightTileId !== 'terminal-1' || swapped.focusedPanel !== 'left') {
  throw new Error('swapping a lone tile must activate both tiles and focus the requested panel')
}

if (swapped.leftTileIds.length === 0 || swapped.rightTileIds.length === 0) {
  throw new Error('swapping a lone tile must not leave a panel empty')
}

const addedTile = showTileInSplitPanel(verticalState, 'agent-1', 'right')

if (addedTile.rightTileIds.join(',') !== 'agent-1,terminal-2' || addedTile.activeRightTileId !== 'agent-1') {
  throw new Error('showing a new tile must add it to the front of the panel and activate it')
}

if (addedTile.leftTileIds.join(',') !== 'terminal-1' || addedTile.activeLeftTileId !== 'terminal-1') {
  throw new Error('showing a new tile must not change the other panel')
}

if (addedTile.focusedPanel !== 'right' || addedTile.orientation !== 'vertical') {
  throw new Error('showing a new tile must focus its panel and keep the orientation')
}

function tile(id: string, zIndex: number): TileState {
  return { id, type: 'terminal', x: 0, y: 0, width: 900, height: 400, zIndex }
}

const threeTiles = [tile('a', 1), tile('b', 3), tile('c', 2)]

const emptySplit: SplitViewState = {
  leftTileIds: [],
  rightTileIds: [],
  activeLeftTileId: null,
  activeRightTileId: null,
  focusedPanel: 'left',
  orientation: 'vertical',
}

test('builds an empty split with fewer than two tiles', () => {
  assert.deepEqual(buildInitialSplitViewState([], null), emptySplit)
  assert.deepEqual(buildInitialSplitViewState([tile('a', 1)], 'a'), emptySplit)
})

test('puts the active tile on the left and the others on the right by z-index', () => {
  assert.deepEqual(buildInitialSplitViewState(threeTiles, 'a'), {
    leftTileIds: ['a'],
    rightTileIds: ['b', 'c'],
    activeLeftTileId: 'a',
    activeRightTileId: 'b',
    focusedPanel: 'left',
    orientation: 'vertical',
  })
  assert.deepEqual(threeTiles.map(({ id }) => id), ['a', 'b', 'c'])
})

test('puts the topmost tile on the left without an existing active tile', () => {
  for (const activeTileId of ['missing', null]) {
    const state = buildInitialSplitViewState(threeTiles, activeTileId)
    assert.deepEqual(state.leftTileIds, ['b'])
    assert.deepEqual(state.rightTileIds, ['c', 'a'])
  }
})

test('drops deleted and repeated tile ids', () => {
  const state = normalizeSplitViewForTiles({
    leftTileIds: ['a', 'gone', 'a'],
    rightTileIds: ['a', 'b', 'c', 'b'],
    activeLeftTileId: 'gone',
    activeRightTileId: 'c',
    focusedPanel: 'right',
    orientation: 'horizontal',
  }, threeTiles, null)

  assert.deepEqual(state, {
    leftTileIds: ['a'],
    rightTileIds: ['b', 'c'],
    activeLeftTileId: 'a',
    activeRightTileId: 'c',
    focusedPanel: 'right',
    orientation: 'horizontal',
  })
})

test('adds a missing active tile to the left and the other missing tiles to the right', () => {
  const tiles = [...threeTiles, tile('d', 4), tile('e', 5)]
  const state = normalizeSplitViewForTiles({
    leftTileIds: ['a'],
    rightTileIds: ['b'],
    activeLeftTileId: 'a',
    activeRightTileId: 'gone',
    focusedPanel: 'right',
    orientation: 'vertical',
  }, tiles, 'd')

  assert.deepEqual(state, {
    leftTileIds: ['d', 'a'],
    rightTileIds: ['b', 'c', 'e'],
    activeLeftTileId: 'd',
    activeRightTileId: 'b',
    focusedPanel: 'right',
    orientation: 'vertical',
  })
})

test('keeps the active left tile when the active tile is already placed', () => {
  const state = normalizeSplitViewForTiles({
    leftTileIds: ['a', 'b'],
    rightTileIds: ['c'],
    activeLeftTileId: 'b',
    activeRightTileId: 'c',
    focusedPanel: 'left',
    orientation: 'vertical',
  }, threeTiles, 'c')

  assert.deepEqual(state.leftTileIds, ['a', 'b'])
  assert.equal(state.activeLeftTileId, 'b')
})

test('rebuilds the split when a panel is empty, keeping only the orientation', () => {
  const state = normalizeSplitViewForTiles({
    leftTileIds: ['a', 'c'],
    rightTileIds: ['gone'],
    activeLeftTileId: 'c',
    activeRightTileId: 'gone',
    focusedPanel: 'right',
    orientation: 'horizontal',
  }, threeTiles, 'a')

  assert.deepEqual(state, {
    leftTileIds: ['a'],
    rightTileIds: ['b', 'c'],
    activeLeftTileId: 'a',
    activeRightTileId: 'b',
    focusedPanel: 'left',
    orientation: 'horizontal',
  })
  assert.deepEqual(
    normalizeSplitViewForTiles({ ...emptySplit, orientation: 'horizontal' }, [tile('a', 1)], 'a'),
    { ...emptySplit, orientation: 'horizontal' },
  )
})

test('compares every split field, including the tab order', () => {
  const state: SplitViewState = {
    leftTileIds: ['a', 'b'],
    rightTileIds: ['c', 'd'],
    activeLeftTileId: 'a',
    activeRightTileId: 'c',
    focusedPanel: 'left',
    orientation: 'vertical',
  }

  assert.equal(areSplitViewStatesEqual(state, { ...state, leftTileIds: ['a', 'b'], rightTileIds: ['c', 'd'] }), true)

  const changes: Partial<SplitViewState>[] = [
    { leftTileIds: ['b', 'a'] },
    { leftTileIds: ['a'] },
    { rightTileIds: ['d', 'c'] },
    { rightTileIds: ['c', 'd', 'e'] },
    { activeLeftTileId: 'b' },
    { activeRightTileId: null },
    { focusedPanel: 'right' },
    { orientation: 'horizontal' },
  ]
  for (const change of changes) {
    assert.equal(areSplitViewStatesEqual(state, { ...state, ...change }), false, JSON.stringify(change))
  }
})
