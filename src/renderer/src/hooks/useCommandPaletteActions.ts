import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentProvider, FileSearchEntry, ShellProfileId, ViewMode, WorkspaceScript } from '@shared/types'
import { requestConfirm } from '../components/AppDialogHost'
import type { CommandPaletteAction } from '../utils/commandPalette'
import type { MainView } from '../utils/layoutState'
import { formatAccelerator } from '../utils/shortcutCatalog'
import type { CommandPaletteStep } from './useAgentsView'
import type { useCanvasActions } from './useCanvasActions'

/** Workspace scripts, listed only while the palette is open. */
export function usePaletteScripts(
  activeWorkspaceId: string,
  commandPaletteStep: CommandPaletteStep | null,
): WorkspaceScript[] {
  const [paletteScripts, setPaletteScripts] = useState<WorkspaceScript[]>([])

  // Scripts are only listed while the palette is open; a late response for another workspace is dropped.
  useEffect(() => {
    if (commandPaletteStep !== 'palette' || !activeWorkspaceId) {
      setPaletteScripts([])
      return
    }
    let active = true
    setPaletteScripts([])
    void window.electron.scripts.snapshot(activeWorkspaceId).then((snapshot) => {
      if (!active || snapshot.workspaceId !== activeWorkspaceId) return
      setPaletteScripts(snapshot.scripts)
    }).catch((error: unknown) => {
      if (active) console.error('[App] Failed to load workspace scripts for the command palette:', error)
    })
    return () => {
      active = false
    }
  }, [activeWorkspaceId, commandPaletteStep])

  return paletteScripts
}

type CanvasActions = ReturnType<typeof useCanvasActions>

interface UseCommandPaletteActionsOptions {
  activeWorkspaceId: string
  activeWorkspaceName: string
  workspaceRootPath: string
  provider: AgentProvider | undefined
  scripts: WorkspaceScript[]
  viewMode: ViewMode
  mainView: MainView
  openHomeShortcut: string
  defaultProfile: { id: ShellProfileId } | undefined
  canSplitView: boolean
  canCreateAgent: boolean
  canCreateNote: boolean
  canCreateBrowser: boolean
  hasWorkspacePanel: boolean
  addTerminal: CanvasActions['addTerminal']
  addNote: CanvasActions['addNote']
  addBrowser: CanvasActions['addBrowser']
  revealCreatedTile: (tileId: string | null) => void
  createAgent: (() => void) | undefined
  closePalette: () => void
  selectViewMode: (mode: ViewMode) => void
  openHome: () => void
  toggleSidebar: () => void
  toggleWorkspacePanel: () => void
  openSettings: () => void
}

/** What the command palette offers in the current context, and what each entry does. */
export function useCommandPaletteActions({
  activeWorkspaceId,
  activeWorkspaceName,
  workspaceRootPath,
  provider: effectiveProvider,
  scripts,
  viewMode,
  mainView,
  openHomeShortcut,
  defaultProfile,
  canSplitView,
  canCreateAgent,
  canCreateNote,
  canCreateBrowser,
  hasWorkspacePanel,
  addTerminal,
  addNote,
  addBrowser,
  revealCreatedTile,
  createAgent,
  closePalette,
  selectViewMode,
  openHome,
  toggleSidebar,
  toggleWorkspacePanel,
  openSettings,
}: UseCommandPaletteActionsOptions) {
  const { t } = useTranslation()

  const commandPaletteNewSessionDetail = useMemo(() => {
    const provider = effectiveProvider
      ? t(effectiveProvider === 'claude' ? 'commandPalette.providerClaude' : 'commandPalette.providerCodex')
      : ''
    return provider ? `${activeWorkspaceName} · ${provider}` : activeWorkspaceName
  }, [activeWorkspaceName, effectiveProvider, t])
  const commandPaletteSearchFiles = useMemo<((query: string) => Promise<FileSearchEntry[]>) | null>(() => (
    workspaceRootPath
      ? (query) => window.electron.files.search(workspaceRootPath, query).then((result) => result.entries)
      : null
  ), [workspaceRootPath])
  const commandPaletteActions = useMemo<CommandPaletteAction[]>(() => {
    const actions: CommandPaletteAction[] = [
      {
        id: 'view-focus',
        label: t('commandPalette.actionViewFocus'),
        icon: 'focus',
        keywords: ['vista', 'view', 'focus', 'enfoque'],
      },
    ]
    if (canSplitView) {
      actions.push({
        id: 'view-split',
        label: t('commandPalette.actionViewSplit'),
        icon: 'split',
        keywords: ['vista', 'view', 'split', 'dividir'],
      })
    }
    actions.push(
      {
        id: 'view-grid',
        label: t('commandPalette.actionViewGrid'),
        icon: 'grid',
        keywords: ['vista', 'view', 'grid', 'grilla', 'cuadrícula'],
      },
      {
        id: 'view-canvas',
        label: t('commandPalette.actionViewCanvas'),
        icon: 'canvas',
        keywords: ['vista', 'view', 'canvas', 'lienzo'],
      },
      {
        id: 'open-home',
        label: t('commandPalette.actionOpenHome'),
        icon: 'home',
        shortcut: formatAccelerator(openHomeShortcut),
      },
    )
    if (defaultProfile) {
      actions.push({
        id: 'new-terminal',
        label: t('commandPalette.actionNewTerminal'),
        icon: 'terminal',
      })
    }
    if (canCreateAgent) {
      actions.push({
        id: 'new-agent-tile',
        label: t('commandPalette.actionNewAgentTile'),
        icon: 'agent',
      })
    }
    if (canCreateNote) {
      actions.push({
        id: 'new-note',
        label: t('commandPalette.actionNewNote'),
        icon: 'note',
      })
    }
    if (canCreateBrowser) {
      actions.push({
        id: 'new-browser',
        label: t('commandPalette.actionNewBrowser'),
        icon: 'browser',
      })
    }
    actions.push({
      id: 'toggle-sidebar',
      label: t('commandPalette.actionToggleSidebar'),
      icon: 'sidebar',
    })
    if (hasWorkspacePanel) {
      actions.push({
        id: 'toggle-workspace-panel',
        label: t('commandPalette.actionToggleWorkspacePanel'),
        icon: 'panel',
      })
    }
    actions.push({
      id: 'open-settings',
      label: t('commandPalette.actionOpenSettings'),
      icon: 'settings',
      keywords: ['ajustes', 'configuración', 'settings', 'config'],
    })
    for (const script of scripts) {
      actions.push({
        id: `script:${script.id}`,
        label: t('commandPalette.actionRunScript', { name: script.name }),
        detail: script.command,
        icon: 'script',
      })
    }
    return actions
  }, [
    canCreateAgent,
    canCreateBrowser,
    canCreateNote,
    canSplitView,
    defaultProfile,
    hasWorkspacePanel,
    openHomeShortcut,
    scripts,
    t,
  ])
  const runCommandPaletteAction = useCallback((actionId: string) => {
    closePalette()

    if (actionId.startsWith('script:')) {
      if (!activeWorkspaceId) return
      const scriptId = actionId.slice('script:'.length)
      void window.electron.scripts.run({ workspaceId: activeWorkspaceId, scriptId }).catch((error: unknown) => {
        void requestConfirm({
          title: t('scripts.runFailed'),
          message: error instanceof Error ? error.message : String(error),
          confirmLabel: t('common.close'),
          hideCancel: true,
        })
      })
      return
    }

    switch (actionId) {
      case 'view-focus':
        // Unlike the top bar button, the palette never flips the Focus variant.
        if (viewMode !== 'fullview' || mainView !== 'workspace') selectViewMode('fullview')
        break
      case 'view-split':
        selectViewMode('splitview')
        break
      case 'view-grid':
        selectViewMode('gridview')
        break
      case 'view-canvas':
        selectViewMode('canvas')
        break
      case 'open-home':
        openHome()
        break
      case 'new-terminal':
        if (defaultProfile) revealCreatedTile(addTerminal(defaultProfile.id))
        break
      case 'new-agent-tile':
        createAgent?.()
        break
      case 'new-note':
        revealCreatedTile(addNote('rich'))
        break
      case 'new-browser':
        revealCreatedTile(addBrowser())
        break
      case 'toggle-sidebar':
        toggleSidebar()
        break
      case 'toggle-workspace-panel':
        toggleWorkspacePanel()
        break
      case 'open-settings':
        openSettings()
        break
    }
  }, [
    activeWorkspaceId,
    addBrowser,
    addNote,
    addTerminal,
    closePalette,
    createAgent,
    defaultProfile,
    mainView,
    openHome,
    openSettings,
    revealCreatedTile,
    selectViewMode,
    t,
    toggleSidebar,
    toggleWorkspacePanel,
    viewMode,
  ])

  return {
    commandPaletteActions,
    runCommandPaletteAction,
    commandPaletteNewSessionDetail,
    commandPaletteSearchFiles,
  }
}
