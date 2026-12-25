import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { TileState, WindowBounds } from '@shared/types'
import { flushReact, installTestDom } from '../testing/testDom'

const document = installTestDom()

type Callback = (event: any) => unknown

const listeners: Record<string, Callback> = {}
const opened: Array<[string, string]> = []

function listen(name: string): (callback: Callback) => () => void {
  return (callback) => {
    listeners[name] = callback
    return () => { delete listeners[name] }
  }
}

Object.assign(globalThis, {
  electron: {
    floating: {
      onSnapshotRequest: listen('snapshot'),
      onUpdateTile: listen('update'),
      onBoundsChanged: listen('bounds'),
      onAttachRequested: listen('attach'),
      open: async (workspaceId: string, tileId: string, _bounds?: WindowBounds) => {
        opened.push([workspaceId, tileId])
      },
    },
  },
})

const ReactDOM = await import('react-dom/client')
const { useCanvasStore } = await import('../store/canvasStore')
const { useFloatingWindows } = await import('./useFloatingWindows')

let resetFloatingRestore: (() => void) | undefined
const resetIdentities = new Set<() => void>()
function Probe(): null {
  resetFloatingRestore = useFloatingWindows()
  resetIdentities.add(resetFloatingRestore)
  return null
}

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
root.render(React.createElement(Probe))
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

function tile(id: string, detached: boolean): TileState {
  return {
    id,
    type: 'terminal',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    zIndex: 1,
    ...(detached ? { floating: { detached: true } } : {}),
  }
}

async function setStore(activeWorkspaceId: string, tiles: TileState[]): Promise<void> {
  useCanvasStore.setState({ activeWorkspaceId, tiles })
  await flushReact()
}

function storeTile(id: string): TileState | undefined {
  return useCanvasStore.getState().tiles.find((entry) => entry.id === id)
}

test('ignores floating window events of another workspace', async () => {
  await setStore('one', [tile('a', true)])
  const bounds = { x: 1, y: 2, width: 300, height: 200 }

  assert.equal(listeners.snapshot({ workspaceId: 'two', tileId: 'a' }), null)
  listeners.update({ workspaceId: 'two', tileId: 'a', patch: { label: 'Other' } })
  listeners.bounds({ workspaceId: 'two', tileId: 'a', bounds })
  listeners.attach({ workspaceId: 'two', tileId: 'a' })
  await flushReact()
  assert.equal(storeTile('a')?.label, undefined)
  assert.deepEqual(storeTile('a')?.floating, { detached: true })

  assert.equal((listeners.snapshot({ workspaceId: 'one', tileId: 'a' }) as { tile: TileState }).tile.id, 'a')
  listeners.update({ workspaceId: 'one', tileId: 'a', patch: { label: 'Mine' } })
  listeners.bounds({ workspaceId: 'one', tileId: 'a', bounds })
  await flushReact()
  assert.equal(storeTile('a')?.label, 'Mine')
  assert.deepEqual(storeTile('a')?.floating?.bounds, bounds)

  listeners.attach({ workspaceId: 'one', tileId: 'a' })
  await flushReact()
  assert.notEqual(storeTile('a')?.floating?.detached, true)
})

test('opens a detached tile once, and again only after the restore state is reset', async () => {
  await setStore('', [])
  resetFloatingRestore?.()
  opened.length = 0

  await setStore('one', [tile('a', true), tile('b', false)])
  assert.deepEqual(opened, [['one', 'a']])

  await setStore('one', [tile('a', true), tile('b', true)])
  assert.deepEqual(opened, [['one', 'a'], ['one', 'b']])

  // Without a workspace nothing is recorded, so coming back does not reopen.
  opened.length = 0
  await setStore('', [])
  await setStore('one', [tile('a', true), tile('b', true)])
  assert.deepEqual(opened, [])

  resetFloatingRestore?.()
  await setStore('one', [tile('a', true), tile('b', true)])
  assert.deepEqual(opened, [['one', 'a'], ['one', 'b']])
  assert.equal(resetIdentities.size, 1)
})
