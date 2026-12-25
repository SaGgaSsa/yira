import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { TileCreationPickers } from '../hooks/useTileCreationPickers'
import { i18n, initializeI18n } from '../i18n'
import { flushReact, installTestDom, TestEvent } from '../testing/testDom'

const document = installTestDom()

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { useTileCreationPickers } = await import('../hooks/useTileCreationPickers')
const { WorkspaceSidebar } = await import('./WorkspaceSidebar')

const noop = () => {}
const never = () => false

let pickers!: TileCreationPickers
function Harness(): React.ReactElement {
  pickers = useTileCreationPickers()
  return (
    <WorkspaceSidebar
      collapsed={false}
      header={{ onCreateWorkspace: noop, onOpenHome: noop, onManageWorkspaces: noop }}
      workspaces={{
        hasWorkspaces: false,
        active: [],
        sessionActiveIds: new Set(),
        expandedIds: new Set(),
        pendingDeactivationIds: new Set(),
        onToggleExpanded: noop,
        onSelect: noop,
        onFocus: noop,
        onConfigure: noop,
        onDeactivate: noop,
      }}
      agents={{
        sessions: [],
        focusedTileId: null,
        menuTileId: null,
        dragActive: false,
        onOpen: noop,
        onFocusTerminal: noop,
        canDrag: never,
        onDragStart: noop,
        canOpenMenu: never,
        onOpenMenu: noop,
      }}
      pickers={pickers}
      footer={{
        remoteTerminalConfigured: false,
        remoteSshAvailable: false,
        selector: {
          canCreateNote: true,
          canCreateBrowser: true,
          canCreateTimer: true,
          boardEnabled: false,
          boardVisible: false,
          onCreateTerminal: noop,
          onCreateNote: noop,
          onCreateBrowser: noop,
          onCreateTimer: noop,
          onCreateBoard: noop,
          onOpenBoard: noop,
        },
        onCreateTerminal: noop,
        onCreateRemoteTerminal: noop,
        onCreateNote: noop,
      }}
    />
  )
}

const container = document.createElement('div') as HTMLElement
document.body.appendChild(container)
const root = ReactDOM.createRoot(container)
root.render(<Harness />)
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

function isShown(text: string): boolean {
  return (container.textContent ?? '').includes(text)
}

async function pressPointer(target: unknown): Promise<void> {
  ;(target as EventTarget).dispatchEvent(new TestEvent('mousedown', { bubbles: true }) as unknown as Event)
  await flushReact()
}

test('closes the pickers on a press outside the footer only', async () => {
  for (const [open, title] of [
    [() => pickers.setShowProfilePicker(true), i18n.t('ui.shellProfiles')],
    [() => pickers.setShowNotePicker(true), i18n.t('ui.noteType')],
  ] as const) {
    open()
    await flushReact()
    assert.ok(isShown(title))

    await pressPointer(pickers.footerRef.current)
    assert.ok(isShown(title))

    await pressPointer(document.body)
    assert.ok(!isShown(title))
  }
})

test('leaves the note picker open when only the profile picker is closed', async () => {
  pickers.setShowProfilePicker(true)
  pickers.setShowNotePicker(true)
  await flushReact()

  // What Escape does.
  pickers.closeProfilePicker()
  await flushReact()
  assert.ok(!isShown(i18n.t('ui.shellProfiles')))
  assert.ok(isShown(i18n.t('ui.noteType')))
})
