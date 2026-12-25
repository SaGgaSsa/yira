import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { WorkspaceScript, WorkspaceScriptsSnapshot } from '@shared/types'
import { initializeI18n } from '../i18n'
import { flushReact, installTestDom } from '../testing/testDom'

const document = installTestDom()

const pendingSnapshots: Array<(snapshot: WorkspaceScriptsSnapshot) => void> = []
Object.assign(globalThis, {
  electron: {
    scripts: {
      snapshot: () => new Promise<WorkspaceScriptsSnapshot>((resolve) => { pendingSnapshots.push(resolve) }),
    },
  },
})

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { useCommandPaletteActions, usePaletteScripts } = await import('./useCommandPaletteActions')

type Options = Parameters<typeof useCommandPaletteActions>[0]

const calls: unknown[][] = []
function record(name: string): (...args: unknown[]) => void {
  return (...args) => { calls.push([name, ...args]) }
}

const fullContext: Options = {
  activeWorkspaceId: 'one',
  activeWorkspaceName: 'Alpha',
  workspaceRootPath: '/repo',
  provider: 'claude',
  scripts: [{ id: 'build', name: 'Build', command: 'npm run build' } as WorkspaceScript],
  viewMode: 'fullview',
  mainView: 'workspace',
  openHomeShortcut: 'CmdOrCtrl+H',
  defaultProfile: { id: 'bash' },
  canSplitView: true,
  canCreateAgent: true,
  canCreateNote: true,
  canCreateBrowser: true,
  hasWorkspacePanel: true,
  addTerminal: () => null,
  addNote: () => null,
  addBrowser: () => null,
  revealCreatedTile: () => {},
  createAgent: undefined,
  closePalette: () => {},
  selectViewMode: record('view'),
  openHome: record('home'),
  toggleSidebar: () => {},
  toggleWorkspacePanel: () => {},
  openSettings: () => {},
}

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)

test.after(async () => {
  root.unmount()
  await flushReact()
})

async function renderPalette(options: Options): Promise<ReturnType<typeof useCommandPaletteActions>> {
  let result!: ReturnType<typeof useCommandPaletteActions>
  function Probe(): null {
    result = useCommandPaletteActions(options)
    return null
  }
  // A new component type each time, so nothing memoized survives from the previous context.
  root.render(React.createElement(Probe))
  await flushReact()
  return result
}

function ids(result: ReturnType<typeof useCommandPaletteActions>): string[] {
  return result.commandPaletteActions.map((action) => action.id)
}

test('offers only the actions that apply to the context', async () => {
  const full = ids(await renderPalette(fullContext))
  for (const id of ['view-split', 'new-terminal', 'new-agent-tile', 'new-note', 'new-browser', 'toggle-workspace-panel', 'script:build']) {
    assert.ok(full.includes(id), id)
  }

  const bare = ids(await renderPalette({
    ...fullContext,
    scripts: [],
    defaultProfile: undefined,
    canSplitView: false,
    canCreateAgent: false,
    canCreateNote: false,
    canCreateBrowser: false,
    hasWorkspacePanel: false,
  }))
  assert.deepEqual(bare, ['view-focus', 'view-grid', 'view-canvas', 'open-home', 'toggle-sidebar', 'open-settings'])
})

test('never flips the Focus variant when already in Focus on the workspace', async () => {
  calls.length = 0
  ;(await renderPalette(fullContext)).runCommandPaletteAction('view-focus')
  assert.deepEqual(calls, [])

  ;(await renderPalette({ ...fullContext, mainView: 'home' })).runCommandPaletteAction('view-focus')
  ;(await renderPalette({ ...fullContext, viewMode: 'canvas' })).runCommandPaletteAction('view-focus')
  assert.deepEqual(calls, [['view', 'fullview'], ['view', 'fullview']])
})

test('drops scripts that arrive for a workspace that is no longer active', async () => {
  let scripts: WorkspaceScript[] = []
  function Scripts({ workspaceId }: { workspaceId: string }): null {
    scripts = usePaletteScripts(workspaceId, 'palette')
    return null
  }
  const script = (id: string) => ({ id }) as WorkspaceScript

  root.render(React.createElement(Scripts, { workspaceId: 'one' }))
  await flushReact()
  root.render(React.createElement(Scripts, { workspaceId: 'two' }))
  await flushReact()

  const [first, second] = pendingSnapshots
  second({ workspaceId: 'two', scripts: [script('new')] } as WorkspaceScriptsSnapshot)
  first({ workspaceId: 'one', scripts: [script('old')] } as WorkspaceScriptsSnapshot)
  await flushReact()
  assert.deepEqual(scripts.map((entry) => entry.id), ['new'])
})
