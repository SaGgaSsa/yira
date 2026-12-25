import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import React from 'react'
import type { AgentActiveSessionSnapshot, BoardState, GridWorkspaceState, WorkspaceMetadata } from '@shared/types'
import {
  canvasFixture,
  gridFixture,
  installFakeWorkspaceIpc,
  tileFixture,
  workspaceFixture,
} from '../testing/fakeWorkspaceIpc'
import { installTestDom, settleReact } from '../testing/testDom'

const document = installTestDom()
const ipc = installFakeWorkspaceIpc()

const ReactDOM = await import('react-dom/client')
const { useCanvasStore } = await import('../store/canvasStore')
const { useWorkspaceLifecycle } = await import('./useWorkspaceLifecycle')

type Lifecycle = ReturnType<typeof useWorkspaceLifecycle>

const one = workspaceFixture('one')
const two = workspaceFixture('two')
const three = workspaceFixture('three')
const grid = workspaceFixture('grid', 'grid')

/** What the hook reported to its owner. */
let events: string[] = []
let boards: Array<BoardState | 'reset'> = []
let metadata: WorkspaceMetadata[] = []
let expanded = new Set<string>()
/** Ids the store went through. */
let seenWorkspaceIds: string[] = []

const stableOptions = {
  registry: {
    listTargets: () => [],
    destroy: async () => {},
    destroyWorkspace: async () => {},
    pruneWorkspace: (workspaceId: string) => ipc.call(`prune:${workspaceId}`, () => undefined),
  },
  updateWorkspaceAttentionCount: () => {},
  clearWorkspaceAttentionCount: (workspaceId: string) => { events.push(`attentionCleared:${workspaceId}`) },
  setBoardState: (board: BoardState) => { boards.push(board) },
  resetBoard: () => { boards.push('reset') },
  resetFloatingRestore: () => { events.push('floatingReset') },
  setHomeOpen: (open: boolean) => { events.push(`home:${open}`) },
  markWorkspaceSessionActive: (workspaceId: string) => { events.push(`sessionActive:${workspaceId}`) },
  setExpandedActiveWorkspaceIds: (update: React.SetStateAction<Set<string>>) => {
    expanded = typeof update === 'function' ? update(expanded) : update
  },
  setWorkspaceMetadata: (update: React.SetStateAction<WorkspaceMetadata[]>) => {
    metadata = typeof update === 'function' ? update(metadata) : update
  },
  agentSessionSnapshotRef: { current: { sessions: [] } as Pick<AgentActiveSessionSnapshot, 'sessions'> },
}

const initialStore = useCanvasStore.getState()
let lifecycle!: Lifecycle
let activations: Set<unknown>
let resets: Set<unknown>
let root: ReturnType<typeof ReactDOM.createRoot>

function Probe({ closePanels }: { closePanels: () => void }): null {
  lifecycle = useWorkspaceLifecycle({ ...stableOptions, closePanels })
  activations.add(lifecycle.activateWorkspace)
  resets.add(lifecycle.resetWorkspaceStore)
  return null
}

async function render(): Promise<void> {
  // A new function on every render, the one parameter that is allowed to change.
  root.render(React.createElement(Probe, { closePanels: () => { events.push('panelsClosed') } }))
  await settleReact()
}

test.beforeEach(async () => {
  useCanvasStore.setState(initialStore, true)
  ipc.reset()
  for (const id of ['one', 'two', 'three']) ipc.write(id, 'canvas', canvasFixture(id))
  ipc.write('grid', 'grid', gridFixture('grid'))
  events = []
  boards = []
  metadata = [one, two, three, grid]
  expanded = new Set()
  seenWorkspaceIds = []
  activations = new Set()
  resets = new Set()
  mock.timers.enable({ apis: ['setTimeout'] })
  root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
  await render()
})

test.afterEach(async () => {
  root.unmount()
  await settleReact()
  mock.timers.reset()
})

useCanvasStore.subscribe((state, previous) => {
  if (state.activeWorkspaceId !== previous.activeWorkspaceId) seenWorkspaceIds.push(state.activeWorkspaceId)
})

/** Loads a workspace as the starting point of a test. */
async function open(workspace: WorkspaceMetadata): Promise<void> {
  await lifecycle.activateWorkspace(workspace)
  await settleReact()
  ipc.log.length = 0
  events = []
}

async function rename(tileId: string, label: string): Promise<void> {
  useCanvasStore.getState().updateTile(tileId, { label })
  await settleReact()
}

/** Lets React run and every debounce expire. */
async function idle(): Promise<void> {
  await settleReact()
  mock.timers.tick(1000)
  await settleReact()
}

function activeId(): string {
  return useCanvasStore.getState().activeWorkspaceId
}

function storeTileIds(): string[] {
  return useCanvasStore.getState().tiles.map((tile) => tile.id)
}

function fileTileIds(workspaceId: string, type: 'canvas' | 'grid' = 'canvas'): string[] {
  return ipc.file(workspaceId, type).tiles.map((tile) => tile.id)
}

function count(entry: string): number {
  return ipc.log.filter((logged) => logged === entry).length
}

test('keeps activateWorkspace and resetWorkspaceStore identities across renders', async () => {
  await open(one)
  await rename('one-1', 'changed')
  await render()
  await lifecycle.activateWorkspace(grid)
  await settleReact()
  await render()

  assert.equal(activations.size, 1)
  assert.equal(resets.size, 1)
})

test('saves nothing while mounting or clearing the store without a workspace', async () => {
  // What the startup load does, after every effect of the mount already ran.
  lifecycle.resetWorkspaceStore()
  await idle()
  assert.deepEqual(ipc.log, [])
})

test('saves the outgoing workspace before loading the next, each into its own file', async () => {
  await open(one)
  // Still waiting for the debounce when the user leaves: it must be saved once.
  await rename('one-1', 'edited')

  await lifecycle.activateWorkspace(two)
  await idle()

  assert.deepEqual(ipc.log, ['save:one:canvas', 'closeFloating:one', 'load:two:canvas', 'board:two', 'setActive:two', 'prune:two'])
  assert.deepEqual(fileTileIds('one'), ['one-1', 'one-2'])
  assert.equal(ipc.file('one').tiles[0].label, 'edited')
  assert.deepEqual(ipc.file('two'), canvasFixture('two'))
  assert.equal(activeId(), 'two')
  assert.deepEqual(storeTileIds(), ['two-1', 'two-2'])
  assert.deepEqual(boards.at(-1), { enabled: true, tasks: [{ id: 'two-task' }] })
  assert.deepEqual([...expanded], ['one', 'two'])
  assert.deepEqual(events, ['home:false', 'sessionActive:two', 'attentionCleared:two'])
})

test('saves a change made while the next workspace loads into the one still on screen', async () => {
  await open(one)
  const release = ipc.hold('load:two:canvas')
  const activation = lifecycle.activateWorkspace(two)
  await settleReact()
  await rename('one-1', 'late')

  release()
  await activation
  await idle()

  assert.equal(count('save:one:canvas'), 2)
  assert.equal(count('save:two:canvas'), 0)
  assert.equal(ipc.file('one').tiles[0].label, 'late')
  assert.deepEqual(fileTileIds('one'), ['one-1', 'one-2'])
  assert.deepEqual(ipc.file('two'), canvasFixture('two'))
})

test('neither saves the outgoing workspace nor updates main when told not to', async () => {
  await open(one)
  await rename('one-1', 'discarded')
  const release = ipc.hold('load:two:canvas')
  const activation = lifecycle.activateWorkspace(two, { persistCurrent: false, updateMain: false })
  // The debounce of the dropped change would expire while loading.
  await idle()

  release()
  await activation
  await idle()

  assert.deepEqual(ipc.log, ['closeFloating:one', 'load:two:canvas', 'board:two', 'prune:two'])
  assert.equal(activeId(), 'two')
})

test('saves a loaded state again only when normalizing changed it', async () => {
  ipc.write('two', 'canvas', { ...canvasFixture('two'), groups: [] })
  await open(one)

  await lifecycle.activateWorkspace(two)
  await idle()
  assert.equal(count('save:two:canvas'), 1)
  assert.equal('groups' in ipc.file('two'), false)

  await lifecycle.activateWorkspace(three)
  await idle()
  assert.equal(count('save:three:canvas'), 0)
})

test('ends in Focus on the remembered tile with focus-last', async () => {
  ipc.write('two', 'canvas', { ...canvasFixture('two'), fullviewActiveTileId: 'two-2' })
  await open(one)

  await lifecycle.activateWorkspace(two, { activationMode: 'focus-last' })
  await settleReact()

  const state = useCanvasStore.getState()
  assert.equal(state.viewMode, 'fullview')
  assert.equal(state.fullviewActiveTileId, 'two-2')
  assert.equal(state.focusedTileId, 'two-2')
  assert.deepEqual(state.selectedTileIds, ['two-2'])
})

// One case per point where an activation waits and then checks it is still the latest one.
for (const point of ['load:two:canvas', 'setActive:two', 'save:two:canvas', 'prune:two']) {
  test(`gives way to a later activation while waiting on ${point}`, async () => {
    const state = { ...canvasFixture('two'), fullviewActiveTileId: 'two-2' }
    // Only a state that normalizing changes is written back while activating.
    ipc.write('two', 'canvas', point === 'save:two:canvas' ? { ...state, groups: [] } : state)
    await open(one)
    seenWorkspaceIds = []

    const release = ipc.hold(point)
    const superseded = lifecycle.activateWorkspace(two, { activationMode: 'focus-last' })
    await settleReact()
    await lifecycle.activateWorkspace(three)
    await settleReact()
    release()
    await superseded
    await idle()

    assert.equal(activeId(), 'three')
    assert.deepEqual(storeTileIds(), ['three-1', 'three-2'])
    assert.equal(useCanvasStore.getState().viewMode, 'canvas')
    assert.deepEqual(fileTileIds('two'), ['two-1', 'two-2'])
    assert.deepEqual(fileTileIds('three'), ['three-1', 'three-2'])
    assert.equal(events.includes('attentionCleared:two'), false)
    // Only the last point is reached after "two" was already on screen.
    assert.deepEqual(seenWorkspaceIds, point === 'prune:two' ? ['two', 'three'] : ['three'])
    if (point === 'load:two:canvas') assert.equal(count('setActive:two'), 0)
  })
}

test('saves, closes the floating windows and empties the store when unloading', async () => {
  await open(one)
  boards = []

  assert.equal(await lifecycle.unloadActiveWorkspace('two'), false)
  assert.deepEqual(ipc.log, [])

  assert.equal(await lifecycle.unloadActiveWorkspace('one'), true)
  await idle()

  assert.deepEqual(ipc.log, ['save:one:canvas', 'closeFloating:one'])
  assert.deepEqual(fileTileIds('one'), ['one-1', 'one-2'])
  assert.equal(activeId(), '')
  assert.deepEqual(storeTileIds(), [])
  assert.deepEqual(boards, ['reset'])
  assert.deepEqual(events, ['floatingReset', 'panelsClosed', 'home:true'])
})

for (const point of ['save:one:canvas', 'closeFloating:one']) {
  test(`leaves a workspace activated while unloading waits on ${point} untouched`, async () => {
    await open(one)
    const release = ipc.hold(point)
    const unload = lifecycle.unloadActiveWorkspace('one')
    await settleReact()
    await lifecycle.activateWorkspace(two)
    await settleReact()
    events = []

    release()
    assert.equal(await unload, false)
    await idle()

    assert.equal(activeId(), 'two')
    assert.deepEqual(storeTileIds(), ['two-1', 'two-2'])
    assert.deepEqual(events, [])
  })
}

for (const point of ['save:one:canvas', 'closeFloating:one']) {
  test(`does not unload once another activation started during ${point}, even before it lands`, async () => {
    await open(one)
    const releaseUnload = ipc.hold(point)
    const unload = lifecycle.unloadActiveWorkspace('one')
    await settleReact()
    const releaseLoad = ipc.hold('load:two:canvas')
    const activation = lifecycle.activateWorkspace(two)
    await settleReact()
    events = []
    const calls = ipc.log.length

    releaseUnload()
    assert.equal(await unload, false)
    // It stops right there: no IPC on behalf of the workspace being left.
    assert.equal(ipc.log.length, calls)
    assert.equal(activeId(), 'one')
    assert.deepEqual(events, [])

    releaseLoad()
    await activation
    assert.equal(activeId(), 'two')
  })
}

test('applies saved settings to the workspace on screen without reloading it', async () => {
  await open(one)
  // Not saved yet when the settings arrive.
  await rename('one-1', 'edited')

  lifecycle.applyWorkspaceConfig({ ...one, name: 'Renamed' })
  await idle()

  assert.equal(useCanvasStore.getState().activeWorkspaceName, 'Renamed')
  assert.equal(metadata.find((entry) => entry.id === 'one')?.name, 'Renamed')
  assert.equal(useCanvasStore.getState().tiles[0].label, 'edited')
  assert.equal(ipc.file('one').tiles[0].label, 'edited')
  assert.equal(count('load:one:canvas'), 0)
})

test('keeps the workspace on screen when the settings of another one arrive late', async () => {
  await open(one)
  await lifecycle.activateWorkspace(two)
  await settleReact()

  lifecycle.applyWorkspaceConfig({ ...one, name: 'Renamed' })
  await idle()

  assert.equal(activeId(), 'two')
  assert.equal(useCanvasStore.getState().activeWorkspaceName, 'TWO')
  assert.equal(metadata.find((entry) => entry.id === 'one')?.name, 'Renamed')
  assert.deepEqual(fileTileIds('one'), ['one-1', 'one-2'])
  assert.deepEqual(ipc.file('two'), canvasFixture('two'))
})

test('turns a canvas workspace into a grid, without the agent session tiles', async () => {
  await open(one)
  useCanvasStore.getState().addTile({
    ...tileFixture('agent-session'),
    agent: { provider: 'claude', sessionId: 'session', surface: 'agents-view' },
  })
  await idle()
  await rename('one-1', 'edited')
  ipc.log.length = 0

  await lifecycle.switchWorkspaceType('grid')
  await idle()

  assert.deepEqual(ipc.log, ['save:one:canvas', 'load:one:grid', 'setType:one:grid', 'save:one:grid'])
  assert.deepEqual(fileTileIds('one'), ['one-1', 'one-2'])
  assert.deepEqual(fileTileIds('one', 'grid'), ['one-1', 'one-2'])
  assert.equal(ipc.file('one', 'grid').tiles[0].label, 'edited')
  const state = useCanvasStore.getState()
  assert.equal(state.activeWorkspaceConfig.type, 'grid')
  assert.equal(state.viewMode, 'gridview')
  assert.deepEqual(storeTileIds(), ['one-1', 'one-2'])
  assert.equal(metadata.find((entry) => entry.id === 'one')?.config.type, 'grid')
})

test('turns a grid workspace into a canvas, keeping its tiles', async () => {
  await open(grid)

  await lifecycle.switchWorkspaceType('canvas', 'fullview')
  await idle()

  assert.deepEqual(ipc.log, ['save:grid:grid', 'load:grid:canvas', 'setType:grid:canvas', 'save:grid:canvas'])
  assert.deepEqual(ipc.file<GridWorkspaceState>('grid', 'grid').tiles.map((tile) => tile.id), ['grid-1', 'grid-2'])
  assert.deepEqual(fileTileIds('grid'), ['grid-1', 'grid-2'])
  const state = useCanvasStore.getState()
  assert.equal(state.activeWorkspaceConfig.type, 'canvas')
  assert.equal(state.viewMode, 'fullview')
  assert.deepEqual(storeTileIds(), ['grid-1', 'grid-2'])
})

test('changes nothing in the store when the type change is refused', async () => {
  await open(one)
  ipc.refuseTypeChange = true
  const before = useCanvasStore.getState()

  await lifecycle.switchWorkspaceType('grid')
  await idle()

  assert.equal(useCanvasStore.getState(), before)
  assert.deepEqual(ipc.log, ['save:one:canvas', 'load:one:grid', 'setType:one:grid'])
  assert.equal(metadata.find((entry) => entry.id === 'one')?.config.type, 'canvas')
})

/** "two" stays on screen, and "one" finishes its type change on disk only. */
function assertLeftAsGrid(): void {
  assert.equal(activeId(), 'two')
  assert.deepEqual(storeTileIds(), ['two-1', 'two-2'])
  assert.equal(useCanvasStore.getState().activeWorkspaceConfig.type, 'canvas')
  assert.deepEqual(ipc.file('two'), canvasFixture('two'))
  assert.equal(ipc.disk.has('two:grid'), false)
  assert.equal(metadata.find((entry) => entry.id === 'one')?.config.type, 'grid')
  assert.deepEqual(fileTileIds('one', 'grid'), ['one-1', 'one-2'])
}

test('keeps a tile created while the type change was pending', async () => {
  await open(one)
  const release = ipc.hold('setType:one:grid')
  const typeSwitch = lifecycle.switchWorkspaceType('grid')
  await settleReact()
  useCanvasStore.getState().addTile(tileFixture('one-3'))
  await settleReact()

  release()
  await typeSwitch
  await idle()

  assert.deepEqual(storeTileIds(), ['one-1', 'one-2', 'one-3'])
  assert.deepEqual(fileTileIds('one', 'grid'), ['one-1', 'one-2', 'one-3'])
})

test('saves later edits of the workspace the user moved to', async () => {
  await open(one)
  const release = ipc.hold('setType:one:grid')
  const typeSwitch = lifecycle.switchWorkspaceType('grid')
  await settleReact()
  await lifecycle.activateWorkspace(two)
  await settleReact()
  release()
  await typeSwitch

  await rename('two-1', 'edited')
  await idle()
  assert.equal(ipc.file('two').tiles[0].label, 'edited')
})

test('keeps the workspace the user moved to while the type change was pending', async () => {
  await open(one)
  const release = ipc.hold('setType:one:grid')
  const typeSwitch = lifecycle.switchWorkspaceType('grid')
  await settleReact()
  await lifecycle.activateWorkspace(two)
  await settleReact()

  release()
  await typeSwitch
  await idle()

  assertLeftAsGrid()
})

// The switch starts after the activation, so only the workspace on screen tells that the user left.
test('keeps the workspace that finishes loading while a later type change is pending', async () => {
  await open(one)
  const releaseLoad = ipc.hold('load:two:canvas')
  const activation = lifecycle.activateWorkspace(two)
  await settleReact()
  const releaseType = ipc.hold('setType:one:grid')
  const typeSwitch = lifecycle.switchWorkspaceType('grid')
  await settleReact()

  releaseLoad()
  await activation
  await settleReact()
  assert.equal(activeId(), 'two')

  releaseType()
  await typeSwitch
  await idle()

  assertLeftAsGrid()
})
