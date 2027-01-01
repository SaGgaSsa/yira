import React, { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { House, Plus, SlidersHorizontal, StickyNote, Terminal } from 'lucide-react'
import type { AgentActiveSession, ShellProfileId, WorkspaceMetadata } from '@shared/types'
import type { WorkApi } from '@shared/workApi'
import type { TileCreationPickers } from '../hooks/useTileCreationPickers'
import { useSidebarWorkspaceOrder } from '../hooks/useSidebarWorkspaceOrder'
import { useWorkSessionLabels } from '../hooks/useWorkSessionLabels'
import { useCanvasStore } from '../store/canvasStore'
import {
  mergeSidebarWorkspaceOrder,
  moveSidebarWorkspace,
  type SidebarDropPlacement,
} from '../utils/workspaceSidebarSections'
import { ActiveWorkspaceEntry } from './ActiveWorkspaceEntry'
import { Sidebar } from './Sidebar'
import { TileCreationMenu } from './TileCreationMenu'
import { TileCreationSelector, type TileCreationSelectorProps } from './TileCreationSelector'

interface SidebarHeaderActions {
  onCreateWorkspace: () => void
  onOpenHome: () => void
  onManageWorkspaces: () => void
}

interface SidebarTileCreation {
  remoteTerminalConfigured: boolean
  remoteSshAvailable: boolean
  selector: TileCreationSelectorProps
  onCreateTerminal: (profileId: ShellProfileId) => void
  onCreateRemoteTerminal: () => void
  onCreateNote: (mode: 'rich' | 'markdown') => void
}

interface SidebarWorkspaces {
  /** False only when no workspace exists at all. */
  hasWorkspaces: boolean
  active: WorkspaceMetadata[]
  sessionActiveIds: ReadonlySet<string>
  expandedIds: ReadonlySet<string>
  pendingDeactivationIds: ReadonlySet<string>
  onToggleExpanded: (workspaceId: string) => void
  onSelect: (workspace: WorkspaceMetadata) => void
  onFocus: (workspace: WorkspaceMetadata) => void
  onConfigure: (workspace: WorkspaceMetadata) => void
  onDeactivate: (workspace: WorkspaceMetadata) => void
}

interface SidebarAgents {
  sessions: readonly AgentActiveSession[]
  /** Tile of the agent shown on screen in the active workspace. */
  focusedTileId: string | null
  menuTileId: string | null
  dragActive: boolean
  onOpen: (workspace: WorkspaceMetadata, session: AgentActiveSession) => void
  onFocusTerminal: (session: AgentActiveSession) => void
  canDrag: (session: AgentActiveSession) => boolean
  onDragStart: (session: AgentActiveSession) => void
  canOpenMenu: (session: AgentActiveSession) => boolean
  onOpenMenu: (session: AgentActiveSession, trigger: HTMLElement) => void
}

interface WorkspaceSidebarProps {
  collapsed: boolean
  header: SidebarHeaderActions
  workspaces: SidebarWorkspaces
  agents: SidebarAgents
  workApi: WorkApi
  pickers: TileCreationPickers
  /** Tile creation footer, or null to leave it out. */
  footer: SidebarTileCreation | null
}

/** Keep it mounted: agent pins live here and last until the app restarts. */
export function WorkspaceSidebar({
  collapsed,
  header,
  workspaces,
  agents,
  workApi,
  pickers,
  footer,
}: WorkspaceSidebarProps): React.ReactElement {
  const { t } = useTranslation()
  const activeWorkspaceId = useCanvasStore((s) => s.activeWorkspaceId)
  const workLabels = useWorkSessionLabels(workApi)
  const availableProfiles = useCanvasStore((s) => s.availableProfiles)
  const { showProfilePicker, showNotePicker, setShowProfilePicker, setShowNotePicker, footerRef } = pickers
  // Kept in memory on purpose: pins last until the app restarts.
  const [pinnedAgentTileIds, setPinnedAgentTileIds] = useState<ReadonlySet<string>>(new Set())
  const [sidebarWorkspaceOrder, setSidebarWorkspaceOrder] = useSidebarWorkspaceOrder()

  const toggleAgentPin = useCallback((tileId: string) => {
    setPinnedAgentTileIds((current) => {
      const next = new Set(current)
      if (!next.delete(tileId)) next.add(tileId)
      return next
    })
  }, [])

  const reorderSidebarWorkspace = useCallback((
    draggedId: string,
    targetId: string,
    placement: SidebarDropPlacement,
  ) => {
    const visibleOrder = moveSidebarWorkspace(
      workspaces.active.map(({ id }) => id),
      draggedId,
      targetId,
      placement,
    )
    setSidebarWorkspaceOrder(mergeSidebarWorkspaceOrder(visibleOrder, sidebarWorkspaceOrder))
  }, [setSidebarWorkspaceOrder, sidebarWorkspaceOrder, workspaces.active])

  const canCreateRemoteTerminal = Boolean(footer && footer.remoteTerminalConfigured && footer.remoteSshAvailable)

  return (
    <Sidebar
      collapsed={collapsed}
      footer={footer ? (
        <div ref={footerRef} className="relative border-t border-border bg-bg-secondary px-3 py-3">
          {showProfilePicker && (
            <div className="absolute bottom-full left-4 z-9999 mb-3 w-[260px]">
              <TileCreationMenu
                title={t('ui.shellProfiles')}
                items={[
                  ...availableProfiles.map((profile) => ({
                    id: profile.id,
                    icon: Terminal,
                    label: profile.label,
                    detail: profile.available ? `[ ${t('ui.ready').toUpperCase()} ]` : `[ ${t('ui.missing').toUpperCase()} ]`,
                    disabled: !profile.available,
                    onClick: () => {
                      footer.onCreateTerminal(profile.id)
                      setShowProfilePicker(false)
                    },
                  })),
                  {
                    id: 'remote-ssh',
                    icon: Terminal,
                    label: t('ui.remoteSsh'),
                    detail: canCreateRemoteTerminal
                      ? `[ ${t('ui.ready').toUpperCase()} ]`
                      : footer.remoteTerminalConfigured
                        ? t('ui.opensshMissingStatus')
                        : t('ui.configureStatus'),
                    disabled: !canCreateRemoteTerminal,
                    title: !footer.remoteTerminalConfigured
                      ? t('ui.configureRemoteTerminalFirst')
                      : !footer.remoteSshAvailable
                        ? t('ui.opensshMissing')
                        : t('ui.createSshTerminal'),
                    onClick: () => {
                      footer.onCreateRemoteTerminal()
                      setShowProfilePicker(false)
                    },
                  },
                ]}
              />
            </div>
          )}

          {showNotePicker && (
            <div className="absolute bottom-full left-4 z-9999 mb-3 w-[260px]">
              <TileCreationMenu
                title={t('ui.noteType')}
                items={[
                  {
                    id: 'rich-note',
                    icon: StickyNote,
                    label: t('ui.richNote'),
                    detail: t('ui.richStatus'),
                    onClick: () => {
                      footer.onCreateNote('rich')
                      setShowNotePicker(false)
                    },
                  },
                  {
                    id: 'markdown-note',
                    icon: StickyNote,
                    label: t('ui.markdownNote'),
                    detail: t('ui.markdownStatus'),
                    onClick: () => {
                      footer.onCreateNote('markdown')
                      setShowNotePicker(false)
                    },
                  },
                ]}
              />
            </div>
          )}

          <TileCreationSelector {...footer.selector} />
        </div>
      ) : undefined}
    >
      <div className="flex h-full flex-col bg-bg-secondary">
        <div className="flex min-h-0 flex-1 flex-col px-3 py-4">
          <div className="-mx-3 mb-3 flex items-center justify-between border-b border-border px-5 pb-3">
            <span className="nd-label text-text-secondary">{t('sidebar.workspaces')}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-display"
                onClick={header.onCreateWorkspace}
                title={t('app.newWorkspace')}
                aria-label={t('app.newWorkspace')}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-display"
                onClick={header.onOpenHome}
                title={t('sidebar.home')}
                aria-label={t('sidebar.home')}
              >
                <House size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-display"
                onClick={header.onManageWorkspaces}
                title={t('app.manageWorkspaces')}
                aria-label={t('app.manageWorkspaces')}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {!workspaces.hasWorkspaces ? (
            <div className="nd-panel-raised rounded-[20px] px-5 py-8 text-center text-text-secondary">
              <div className="nd-label">{t('common.none')}</div>
              <div className="mt-3 text-sm text-text-disabled">{t('sidebar.emptyWorkspaces')}</div>
            </div>
          ) : (
            <div className="-mx-3 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
              {workspaces.active.length === 0 ? (
                <div className="px-5 py-2 text-sm text-text-disabled">
                  {t('sidebar.noActiveWorkspaces')}
                </div>
              ) : (
                <div className="min-h-0 flex-1">
                  {workspaces.active.map((workspace) => (
                    <ActiveWorkspaceEntry
                      key={workspace.id}
                      workspace={workspace}
                      sessions={agents.sessions}
                      expanded={workspaces.expandedIds.has(workspace.id)}
                      onToggleExpanded={() => workspaces.onToggleExpanded(workspace.id)}
                      onOpenAgent={agents.onOpen}
                      onFocusAgentTerminal={agents.onFocusTerminal}
                      focusedAgentTileId={workspace.id === activeWorkspaceId ? agents.focusedTileId : null}
                      pinnedAgentTileIds={pinnedAgentTileIds}
                      onToggleAgentPin={toggleAgentPin}
                      active={workspace.id === activeWorkspaceId}
                      sessionActive={workspaces.sessionActiveIds.has(workspace.id)}
                      onClick={() => workspaces.onSelect(workspace)}
                      onConfigure={() => workspaces.onConfigure(workspace)}
                      onFocus={() => workspaces.onFocus(workspace)}
                      onDeactivate={() => workspaces.onDeactivate(workspace)}
                      deactivatePending={workspaces.pendingDeactivationIds.has(workspace.id)}
                      onReorder={reorderSidebarWorkspace}
                      canDragAgent={agents.canDrag}
                      onAgentDragStart={agents.onDragStart}
                      agentDragActive={agents.dragActive}
                      canOpenAgentMenu={agents.canOpenMenu}
                      onOpenAgentMenu={agents.onOpenMenu}
                      agentMenuTileId={agents.menuTileId}
                      workLabels={workLabels}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Sidebar>
  )
}
