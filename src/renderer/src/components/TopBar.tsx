import React from 'react'
import { Settings, Grid3x3, LayoutGrid, Columns2, PanelLeft, PanelRight, SquareSplitHorizontal, SquareSplitVertical, Activity, RectangleVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentProvider, AgentUsageSnapshot, SplitOrientation, ViewMode, WorkspaceConfig, WorkspaceType } from '@shared/types'
import type { WorkApi } from '@shared/workApi'
import type { MainView } from '../utils/layoutState'
import { AgentUsageIndicator } from './AgentUsageIndicator'
import { WorkspaceRunControl } from './WorkspaceRunControl'
import { TileLauncher, type TileLauncherProps } from './TileLauncher'
import { WorkspaceSwitcher, type WorkspaceSwitcherProps } from './WorkspaceSwitcher'
import { ZenTimerControl } from './ZenTimerControl'
import { WorkButton } from './work/WorkButton'
import { useSettingsStore } from '@/store/settingsStore'

interface TopBarProps {
  hasWorkspace: boolean
  workspaceId?: string
  workspaceName: string
  workspaceConfig: WorkspaceConfig
  onEditWorkspaceScripts: () => void
  onSaveWorkspaceCommand: (command: string) => Promise<void>
  zoom: number
  viewMode: ViewMode
  splitOrientation: SplitOrientation
  workspaceType: WorkspaceType
  canSplitView: boolean
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  mainView: MainView
  onToggleActivity: () => void
  workApi: WorkApi
  onToggleWork: () => void
  /** Focus view limits terminals to the reading column. */
  readingMode: boolean
  agentProvider?: AgentProvider
  agentUsage: AgentUsageSnapshot | null
  hasWorkspacePanel: boolean
  workspacePanelOpen: boolean
  onToggleWorkspacePanel: () => void
  tileLauncher: TileLauncherProps
  /** Controls of the tile on screen in Focus, which has no header of its own. */
  focusedTileControls?: React.ReactNode
  workspaceSwitcher: WorkspaceSwitcherProps
  onSetViewMode: (mode: ViewMode) => void
  onFitToContent: () => void
  onZoomToggle: () => void
  onToggleSettings: () => void
  onOpenZenWorkspace?: (workspaceId: string) => void
}

function SegmentedButton({
  active,
  label,
  title,
  icon: Icon,
  onClick,
  disabled = false,
}: {
  active?: boolean
  label: string
  title?: string
  icon: typeof LayoutGrid
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      className={`relative inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
        active
          ? 'bg-text-primary text-text-inverse'
          : 'text-text-secondary hover:bg-hover-bg hover:text-text-primary'
      } disabled:cursor-not-allowed disabled:opacity-40`}
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      aria-label={label}
    >
      <Icon size={14} />
    </button>
  )
}

export function TopBar({
  hasWorkspace,
  workspaceId,
  workspaceName,
  workspaceConfig,
  onEditWorkspaceScripts,
  onSaveWorkspaceCommand,
  zoom,
  viewMode,
  splitOrientation,
  workspaceType,
  canSplitView,
  sidebarCollapsed,
  onToggleSidebar,
  mainView,
  onToggleActivity,
  workApi,
  onToggleWork,
  readingMode,
  agentProvider,
  agentUsage,
  hasWorkspacePanel,
  workspacePanelOpen,
  onToggleWorkspacePanel,
  tileLauncher,
  focusedTileControls,
  workspaceSwitcher,
  onSetViewMode,
  onFitToContent,
  onZoomToggle,
  onToggleSettings,
  onOpenZenWorkspace,
}: TopBarProps): React.ReactElement {
  const { t } = useTranslation()
  const agents = useSettingsStore((state) => state.agents)
  const workEnabled = useSettingsStore((state) => state.work.enabled)
  const zoomPercent = Math.round(zoom * 100)
  const SplitIcon = splitOrientation === 'horizontal' ? SquareSplitVertical : SquareSplitHorizontal
  const isGridWorkspace = workspaceType === 'grid'
  const activityOpen = mainView === 'activity'
  const workOpen = mainView === 'work'
  const settingsOpen = mainView === 'settings'
  const homeOpen = mainView === 'home'
  // With Activity, Work, Settings or Home on top, no view button is selected and the tile controls are hidden.
  const overlayOpen = mainView !== 'workspace'
  const focusActive = !overlayOpen && viewMode === 'fullview'
  const FocusIcon = readingMode ? RectangleVertical : Columns2
  const workButton = workEnabled && <WorkButton api={workApi} sessions={workspaceSwitcher.sessions} active={workOpen} onClick={onToggleWork} />
  const sidebarButton = (
    <button
      className="inline-flex shrink-0 h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display disabled:cursor-not-allowed disabled:opacity-40"
      onClick={onToggleSidebar}
      // The settings menu takes the place of the sidebar and is always shown.
      disabled={settingsOpen}
      title={sidebarCollapsed ? t('sidebar.open') : t('sidebar.collapse')}
      aria-label={sidebarCollapsed ? t('sidebar.open') : t('sidebar.collapse')}
    >
      <PanelLeft size={14} />
    </button>
  )
  const settingsButton = (
    <button
      className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
        settingsOpen
          ? 'bg-text-primary text-text-inverse'
          : 'text-text-secondary hover:bg-hover-bg hover:text-text-display'
      }`}
      onClick={onToggleSettings}
      title={t('common.settings')}
      aria-label={t('common.settings')}
      aria-pressed={settingsOpen}
    >
      <Settings size={14} />
    </button>
  )

  return (
    <header className="window-titlebar nd-panel relative flex shrink-0 items-center border-x-0 border-t-0">
      {/* These do not depend on a workspace, so they stay reachable before any is open. */}
      {!hasWorkspace && (
        <>
          <div className="flex items-center gap-1">
            {sidebarButton}
            {workButton}
          </div>
          <div className="ml-auto flex items-center">{settingsButton}</div>
        </>
      )}
      {hasWorkspace && (
        <>
          <div className="flex max-w-[calc(50%-16rem)] items-center gap-1 overflow-hidden">
            {sidebarButton}
            <button
              className={`relative inline-flex shrink-0 h-7 w-7 items-center justify-center rounded-md transition-colors ${
                activityOpen
                  ? 'bg-text-primary text-text-inverse'
                  : 'text-text-secondary hover:bg-hover-bg hover:text-text-primary'
              }`}
              onClick={onToggleActivity}
              title={t('activity.activity')}
              aria-label={t('activity.activity')}
              aria-pressed={activityOpen}
            >
              <Activity size={14} />
            </button>
            {workButton}
            {agentProvider && agents[agentProvider]?.enabled && <AgentUsageIndicator provider={agentProvider} snapshot={agentUsage?.[agentProvider]} />}
          </div>

          <div className="absolute left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-md border border-border-visible bg-bg-secondary px-0.5 top-1/2">
            {/* Anchored before the switcher so the centered view buttons never move. */}
            <div className="absolute right-full top-1/2 mr-1.5 -translate-y-1/2">
              <WorkspaceSwitcher {...workspaceSwitcher} />
            </div>
            <SegmentedButton
              active={focusActive}
              label={t('shortcuts.focus')}
              title={readingMode ? t('ui.focusReading') : undefined}
              icon={FocusIcon}
              onClick={() => onSetViewMode('fullview')}
            />
            <SegmentedButton
              active={!overlayOpen && viewMode === 'splitview'}
              label={t('shortcuts.split')}
              title={splitOrientation === 'horizontal' ? 'Split top/bottom' : 'Split left/right'}
              icon={SplitIcon}
              onClick={() => onSetViewMode('splitview')}
              disabled={!canSplitView}
            />
            {isGridWorkspace ? (
              <SegmentedButton
                active={!overlayOpen && viewMode === 'gridview'}
                label={t('shortcuts.grid')}
                title={viewMode === 'gridview' ? t('workspace.canvas') : t('shortcuts.grid')}
                icon={Grid3x3}
                onClick={() => onSetViewMode(viewMode === 'gridview' && !overlayOpen ? 'canvas' : 'gridview')}
              />
            ) : (
              <SegmentedButton
                active={!overlayOpen && viewMode === 'canvas'}
                label={t('shortcuts.canvas')}
                title={viewMode === 'canvas' ? t('shortcuts.grid') : t('shortcuts.canvas')}
                icon={LayoutGrid}
                onClick={() => onSetViewMode(viewMode === 'canvas' && !overlayOpen ? 'gridview' : 'canvas')}
              />
            )}
            {/* Anchored past the switcher so expanding it never shifts the centered buttons. */}
            {!overlayOpen && (
              <div className="absolute left-full top-1/2 ml-1.5 -translate-y-1/2">
                <TileLauncher {...tileLauncher} />
              </div>
            )}
          </div>

          <div className="ml-auto flex items-center justify-end gap-1">
            {focusActive && focusedTileControls && <div className="flex min-w-0 max-w-48">{focusedTileControls}</div>}
            <ZenTimerControl
              workspaceId={workspaceId ?? null}
              onOpenWorkspace={onOpenZenWorkspace ?? (() => {})}
            />
            {!isGridWorkspace && !overlayOpen && (
              <>
                <button
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={onFitToContent}
                  disabled={viewMode !== 'canvas'}
                  title={t('canvas.showAll')}
                  aria-label={t('canvas.showAll')}
                >
                  <Columns2 size={14} />
                </button>
                <button
                  className="inline-flex h-7 items-center rounded-md px-1.5 tabular-nums text-xs text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display"
                  onClick={onZoomToggle}
                  title={t('ui.toggleZoom')}
                >
                  {zoomPercent}%
                </button>
              </>
            )}

            {/* Scripts belong to the active workspace, so the control stays available in Agents View. */}
            {workspaceId && !activityOpen && !workOpen && !settingsOpen && (
              <WorkspaceRunControl
                workspaceId={workspaceId}
                workspaceName={workspaceName}
                workspaceConfig={workspaceConfig}
                onEditCommands={() => onEditWorkspaceScripts()}
                onSaveCommand={onSaveWorkspaceCommand}
              />
            )}

            {hasWorkspacePanel && !overlayOpen && (
              <button
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display ${workspacePanelOpen ? 'text-text-display' : ''}`}
                onClick={onToggleWorkspacePanel}
                title={workspacePanelOpen ? 'Hide workspace panel' : 'Show workspace panel'}
                aria-label={workspacePanelOpen ? 'Hide workspace panel' : 'Show workspace panel'}
              >
                <PanelRight size={14} />
              </button>
            )}

            {settingsButton}
          </div>
        </>
      )}
    </header>
  )
}
