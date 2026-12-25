import type { CanvasState, GridWorkspaceState, TileState, WindowClosePreparationRequest, WorkspaceMetadata, WorkspaceType } from '@shared/types'
import { normalizeWorkspaceConfig } from '@shared/workspaceConfig'
import { reconcileGridStateWithSharedTiles } from '@shared/workspaceTypeSwitch'
import { normalizeCanvasStateForJson } from '../utils/canvasStateNormalization'

// The IPC that loading and saving a workspace goes through, over an in-memory disk.
// Only tests import this file.

type ClosePreparationListener = (request: WindowClosePreparationRequest) => void | Promise<void>

export function workspaceFixture(id: string, type: WorkspaceType = 'canvas'): WorkspaceMetadata {
  return { id, name: id.toUpperCase(), config: normalizeWorkspaceConfig({ type }) } as WorkspaceMetadata
}

export function tileFixture(id: string): TileState {
  return { id, type: 'terminal', x: 0, y: 0, width: 600, height: 400, zIndex: 1 }
}

/** Tiles `<id>-1` and `<id>-2`, already as normalizing would leave them. */
export function canvasFixture(id: string): CanvasState {
  return normalizeCanvasStateForJson({
    tiles: [tileFixture(`${id}-1`), tileFixture(`${id}-2`)],
    viewport: { tx: 0, ty: 0, zoom: 1 },
    nextZIndex: 2,
    focusedTileId: `${id}-1`,
    viewMode: 'canvas',
    fullviewActiveTileId: `${id}-1`,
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
}

export function gridFixture(id: string): GridWorkspaceState {
  return reconcileGridStateWithSharedTiles(null, canvasFixture(id).tiles)
}

/** Sets `window.electron`. Call it after installing the test DOM. */
export function installFakeWorkspaceIpc() {
  const disk = new Map<string, unknown>()
  const log: string[] = []
  const gates = new Map<string, Promise<void>>()
  let closeListener: ClosePreparationListener | undefined

  /** The work happens when called; only the answer can be held back. */
  function call<T>(key: string, produce: () => T): Promise<T> {
    log.push(key)
    const value = produce()
    const gate = gates.get(key)
    if (!gate) return Promise.resolve(value)
    gates.delete(key)
    return gate.then(() => value)
  }

  const ipc = {
    disk,
    log,
    refuseTypeChange: false,
    call,
    /** The next call logged as `key` is not answered until the returned function runs. */
    hold(key: string): () => void {
      let release!: () => void
      gates.set(key, new Promise<void>((resolve) => { release = resolve }))
      return release
    },
    file<T = CanvasState>(workspaceId: string, type: WorkspaceType = 'canvas'): T {
      return disk.get(`${workspaceId}:${type}`) as T
    },
    write(workspaceId: string, type: WorkspaceType, state: unknown): void {
      disk.set(`${workspaceId}:${type}`, structuredClone(state))
    },
    async requestClose(phase: WindowClosePreparationRequest['phase']): Promise<void> {
      await closeListener?.({ phase } as WindowClosePreparationRequest)
    },
    reset(): void {
      disk.clear()
      gates.clear()
      log.length = 0
      ipc.refuseTypeChange = false
    },
  }

  Object.assign(globalThis, {
    electron: {
      canvas: {
        load: (id: string, type: WorkspaceType) => call(`load:${id}:${type}`, () => structuredClone(disk.get(`${id}:${type}`) ?? null)),
        save: (id: string, state: unknown, type: WorkspaceType) => call(`save:${id}:${type}`, () => ipc.write(id, type, state)),
      },
      board: {
        load: (id: string) => call(`board:${id}`, () => ({ enabled: true, tasks: [{ id: `${id}-task` }] })),
      },
      workspace: {
        setActive: (id: string) => call(`setActive:${id}`, () => undefined),
        setType: (id: string, type: WorkspaceType) => call(`setType:${id}:${type}`, () => (
          ipc.refuseTypeChange ? null : workspaceFixture(id, type)
        )),
      },
      floating: {
        closeWorkspace: (id: string) => call(`closeFloating:${id}`, () => undefined),
      },
      window: {
        onClosePreparationRequest: (listener: ClosePreparationListener) => {
          closeListener = listener
          return () => { closeListener = undefined }
        },
      },
    },
  })

  return ipc
}
