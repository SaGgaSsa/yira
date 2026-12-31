import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import React from 'react'
import { UNSAVED_CHANGES_ERROR } from '@shared/types'
import { canvasFixture, gridFixture, installFakeWorkspaceIpc, workspaceFixture } from '../testing/fakeWorkspaceIpc'
import { installTestDom, settleReact } from '../testing/testDom'
import type { WorkspaceAutosave } from './useWorkspaceAutosave'

const document = installTestDom()
const ipc = installFakeWorkspaceIpc()

const ReactDOM = await import('react-dom/client')
const { useCanvasStore } = await import('../store/canvasStore')
const { windowBufferRegistry } = await import('../utils/windowBufferRegistry')
const { useUnsavedChanges } = await import('./useUnsavedChanges')
const { useWorkspaceAutosave } = await import('./useWorkspaceAutosave')

const initialStore = useCanvasStore.getState()
let autosave!: WorkspaceAutosave
let root: ReturnType<typeof ReactDOM.createRoot>

function Probe(): null {
  autosave = useWorkspaceAutosave()
  return null
}

/** Puts a workspace on screen the way loading one does. */
async function restore(id: string, type: 'canvas' | 'grid' = 'canvas'): Promise<void> {
  const { name, config } = workspaceFixture(id, type)
  autosave.skipNextAutosave()
  if (type === 'grid') useCanvasStore.getState().restoreGridWorkspaceState(id, name, config, gridFixture(id))
  else useCanvasStore.getState().restoreWorkspaceState(id, name, config, canvasFixture(id))
  await settleReact()
}

async function rename(tileId: string, label: string): Promise<void> {
  useCanvasStore.getState().updateTile(tileId, { label })
  await settleReact()
}

test.beforeEach(async () => {
  useCanvasStore.setState(initialStore, true)
  ipc.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
  root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
  root.render(React.createElement(Probe))
  await settleReact()
})

test.afterEach(async () => {
  root.unmount()
  await settleReact()
  mock.timers.reset()
})

test('saves a change of tiles once, 500ms after the last one', async () => {
  await restore('one')

  await rename('one-1', 'first')
  mock.timers.tick(499)
  await rename('one-1', 'second')
  mock.timers.tick(499)
  assert.deepEqual(ipc.log, [])

  mock.timers.tick(1)
  assert.deepEqual(ipc.log, ['save:one:canvas'])
  assert.equal(ipc.file('one').tiles[0].label, 'second')
})

test('saves with the type of the active workspace', async () => {
  await restore('three', 'grid')
  await rename('three-1', 'changed')
  mock.timers.tick(500)
  assert.deepEqual(ipc.log, ['save:three:grid'])
})

test('does not save what was just restored', async () => {
  await restore('one')
  await restore('two')
  mock.timers.tick(1000)
  assert.deepEqual(ipc.log, [])
})

test('saves after a viewport change', async () => {
  await restore('one')
  useCanvasStore.getState().setViewport({ tx: 10, ty: 20, zoom: 2 })
  mock.timers.tick(500)
  assert.deepEqual(ipc.log, ['save:one:canvas'])
  assert.deepEqual(ipc.file('one').viewport, { tx: 10, ty: 20, zoom: 2 })
})

test('drops a pending save when the store already holds another workspace', async () => {
  await restore('one')
  await rename('one-1', 'pending')
  // No React turn in between, so the timer of "one" is still the pending one.
  useCanvasStore.setState({ activeWorkspaceId: 'two' })
  mock.timers.tick(500)
  assert.deepEqual(ipc.log, [])
})

test('only flushes the buffers on the flush phase, and also saves on the persist phase', async (t) => {
  let flushes = 0
  t.after(windowBufferRegistry.register('autosave-test', () => { flushes += 1 }))
  await restore('one')
  await rename('one-1', 'closing')

  await ipc.requestClose('flush')
  assert.equal(flushes, 1)
  assert.deepEqual(ipc.log, [])

  await ipc.requestClose('persist')
  assert.equal(flushes, 2)
  assert.deepEqual(ipc.log, ['save:one:canvas'])
  mock.timers.tick(1000)
  assert.deepEqual(ipc.log, ['save:one:canvas'])
})

test('refuses to close over unsaved changes until the user discards them', async (t) => {
  let flushes = 0
  t.after(windowBufferRegistry.register('unsaved-test', () => { flushes += 1 }))
  await restore('one')
  await rename('one-1', 'closing')
  function Form(): null {
    useUnsavedChanges(true)
    return null
  }
  root.render(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(Form)))
  await settleReact()

  await assert.rejects(ipc.requestClose('flush'), { message: UNSAVED_CHANGES_ERROR })
  assert.equal(flushes, 0)

  await ipc.requestClose('flush', { discardUnsavedChanges: true })
  await ipc.requestClose('persist')
  assert.equal(flushes, 2)
  assert.deepEqual(ipc.log, ['save:one:canvas'])
})
