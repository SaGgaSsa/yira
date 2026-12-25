import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkspaceMetadata } from '@shared/types'
import { useCanvasStore } from '../store/canvasStore'
import { useSettingsStore } from '../store/settingsStore'
import { shouldQueueAlertForZen, useZenStore } from '../store/zenStore'
import {
  buildAgentAlertNotificationText,
  decideAgentAlertNotification,
} from '../utils/agentAlertNotifications'
import { playAgentAlertSound } from '../utils/agentAlertSound'

interface UseAgentAlertsOptions {
  workspaceMetadata: WorkspaceMetadata[]
  goToWorkspaceTerminal: (workspace: WorkspaceMetadata, tileId: string | null, reveal?: 'current-view' | 'focus') => void
  openAgentsViewSession: (workspaceId: string, tileId: string, reveal?: 'current-view' | 'focus') => void
  closeTileMenu: () => void
}

/** Sounds and desktop notifications for agent alerts, and where a clicked notification leads. */
export function useAgentAlerts({
  workspaceMetadata,
  goToWorkspaceTerminal,
  openAgentsViewSession,
  closeTileMenu,
}: UseAgentAlertsOptions): void {
  const { t } = useTranslation()

  useEffect(() => {
    return window.electron.agents.onAlert((event) => {
      if (shouldQueueAlertForZen(useZenStore.getState().session, event.workspaceId)) {
        useZenStore.getState().queueAlert(event)
        return
      }

      const canvasState = useCanvasStore.getState()
      const tile = canvasState.tiles.find((entry) => entry.id === event.tileId)
      const decision = decideAgentAlertNotification({
        enabled: useSettingsStore.getState().notifications.desktopAlertsEnabled,
        windowFocused: document.hasFocus(),
        activeWorkspaceId: canvasState.activeWorkspaceId,
        alertWorkspaceId: event.workspaceId,
        tileMuted: tile?.type === 'terminal' && tile.notificationsMuted === true,
      })

      if (decision.sound) {
        playAgentAlertSound(event.priority === 'intervention' ? 'intervention' : 'completed')
      }
      if (!decision.toast) return

      const workspace = workspaceMetadata.find((entry) => entry.id === event.workspaceId)
      const providerLabel = t(event.provider === 'claude' ? 'agentsView.claude' : 'agentsView.codex')
      const eventLabel = t({
        completed: 'agentAlert.completed',
        failed: 'agentAlert.failed',
        input: 'agentAlert.input',
        permission: 'agentAlert.permission',
      }[event.event])
      const notificationText = buildAgentAlertNotificationText({
        providerLabel,
        workspaceName: workspace?.name ?? null,
        sessionTitle: event.sessionTitle,
        eventLabel,
        detail: event.detail,
      })

      void window.electron.notifications.showAgentAlert({
        ...notificationText,
        workspaceId: event.workspaceId,
        tileId: event.tileId,
        surface: event.surface,
      }).catch((error) => {
        console.error('[App] Failed to show agent alert notification:', error)
      })
    })
  }, [t, workspaceMetadata])

  useEffect(() => {
    return window.electron.notifications.onAgentAlertClicked(({ workspaceId, tileId, surface }) => {
      if (!workspaceId) return
      closeTileMenu()
      if (surface === 'agents-view') {
        openAgentsViewSession(workspaceId, tileId, 'current-view')
        return
      }
      const workspace = workspaceMetadata.find((entry) => entry.id === workspaceId)
      if (!workspace) return
      goToWorkspaceTerminal(workspace, tileId, 'current-view')
    })
  }, [closeTileMenu, goToWorkspaceTerminal, openAgentsViewSession, workspaceMetadata])
}
