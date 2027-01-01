import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentActiveSession, ShellProfileId } from '@shared/types'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import { requestConfirm } from '../components/AppDialogHost'
import type { AgentSessionTileActions } from '../components/AgentSessionTileContext'
import type { CommandPaletteSessionAction } from '../components/CommandPalette'
import { useCanvasStore } from '../store/canvasStore'
import { getAgentSessionSurface } from '../utils/activityPalette'
import { sanitizeAgentCwd } from '../utils/agentPanel'

interface SessionRuntimeRegistry {
  destroy: (target: TerminalSessionTarget, destroyPty: boolean) => Promise<unknown>
}

/** Ends a temporary agent session. Resolves false when it stays open. */
export function useCloseAgentSession(registry: SessionRuntimeRegistry): (session: AgentActiveSession) => Promise<boolean> {
  const { t } = useTranslation()

  return useCallback(async (session: AgentActiveSession): Promise<boolean> => {
    // Closing kills the agent process, so ask first unless it already finished.
    if (session.status === 'working' || session.status === 'needs-input') {
      const confirmed = await requestConfirm({
        title: t('agentsView.closeActiveSessionTitle'),
        message: session.status === 'working'
          ? t('agentsView.closeWorkingSessionMessage')
          : t('agentsView.closeNeedsInputSessionMessage'),
        confirmLabel: t('agentsView.closeSession'),
        cancelLabel: t('ui.keepOpen'),
        danger: true,
      })
      if (!confirmed) return false
    }
    try {
      const result = await window.electron.agents.closeSession({
        workspaceId: session.workspaceId,
        tileId: session.tileId,
      })
      // The IPC close already stopped the daemon PTY; dispose the renderer runtime without issuing a second PTY destroy.
      await registry.destroy({ workspaceId: session.workspaceId, tileId: session.tileId }, false)
      if (result.worktree === 'kept') {
        void requestConfirm({
          title: t('agentsView.worktreeKeptTitle'),
          message: t(result.worktreeKeptReason === 'shared' ? 'agentsView.worktreeKeptSharedMessage' : 'agentsView.worktreeKeptMessage', {
            path: result.worktreeRoot ?? t('agentsView.worktreePathUnavailable'),
          }),
          confirmLabel: t('common.close'),
          hideCancel: true,
        })
      }
      return true
    } catch (error) {
      void requestConfirm({
        title: t('agentsView.closeSessionErrorTitle'),
        message: error instanceof Error ? error.message : String(error),
        confirmLabel: t('common.close'),
        hideCancel: true,
      })
      return false
    }
  }, [registry, t])
}

interface UseAgentSessionActionsOptions {
  activeWorkspaceId: string
  /** Temporary sessions of the active workspace. */
  sessions: readonly AgentActiveSession[]
  /** Shell profile a pinned session's tile gets; without one nothing can be pinned. */
  defaultProfile: { id: ShellProfileId } | undefined
  agentTilesEnabled: boolean
  closeSessionDialog: () => void
  openSession: (session: AgentActiveSession, options: { split: boolean }) => void
  canOpenSessionInSplit: (session: AgentActiveSession) => boolean
  closeAgentsSession: (session: AgentActiveSession) => Promise<boolean>
}

/** Pinning temporary agent sessions, and the actions the palette offers on a session. */
export function useAgentSessionActions({
  activeWorkspaceId,
  sessions,
  defaultProfile,
  agentTilesEnabled,
  closeSessionDialog,
  openSession,
  canOpenSessionInSplit,
  closeAgentsSession,
}: UseAgentSessionActionsOptions) {
  const { t } = useTranslation()
  const updateTile = useCanvasStore((s) => s.updateTile)

  const pinAgentsSession = useCallback(async (session: AgentActiveSession) => {
    if (!defaultProfile) return
    const confirmed = await requestConfirm({
      title: t('agentsView.pinSessionTitle'),
      message: t('agentsView.pinSessionMessage'),
      confirmLabel: t('agentsView.pinSessionConfirm'),
      cancelLabel: t('common.cancel'),
    })
    if (!confirmed) return
    const sessionTile = useCanvasStore.getState().tiles.find((tile) => tile.id === session.tileId)
    if (!sessionTile?.agent) return
    // Turn the tile into a regular agent tile before the session snapshot drops it, so it keeps
    // its place and its terminal stays attached to the running agent.
    updateTile(session.tileId, {
      shellProfileId: defaultProfile.id,
      agent: {
        provider: session.provider,
        sessionId: session.sessionId,
        ...(session.botId ? { botId: session.botId } : {}),
        ...(session.environmentIds?.length ? { environmentIds: session.environmentIds } : {}),
      },
    })
    try {
      const result = await window.electron.agents.pinSession({ workspaceId: session.workspaceId, tileId: session.tileId })
      const cwd = sanitizeAgentCwd(result.cwd)
      updateTile(session.tileId, {
        agent: {
          provider: result.provider,
          ...(result.sessionId ? { sessionId: result.sessionId } : {}),
          ...(cwd ? { cwd } : {}),
          ...(result.botId ? { botId: result.botId } : {}),
          ...(result.environmentIds?.length ? { environmentIds: result.environmentIds } : {}),
        },
      })
    } catch (error) {
      updateTile(session.tileId, { shellProfileId: sessionTile.shellProfileId, agent: sessionTile.agent })
      void requestConfirm({
        title: t('agentsView.pinSessionErrorTitle'),
        message: error instanceof Error ? error.message : String(error),
        confirmLabel: t('common.close'),
        hideCancel: true,
      })
    }
  }, [defaultProfile, t, updateTile])
  const canPinAgentsSession = Boolean(agentTilesEnabled && defaultProfile)
  const getSessionActions = useCallback((session: AgentActiveSession): CommandPaletteSessionAction[] => {
    const actions: CommandPaletteSessionAction[] = [
      {
        id: 'open',
        label: t('commandPalette.sessionOpen'),
        icon: 'open',
        shortcut: '↵',
        run: () => {
          closeSessionDialog()
          openSession(session, { split: false })
        },
      },
    ]

    if (canOpenSessionInSplit(session)) {
      actions.push({
        id: 'split',
        label: t('commandPalette.sessionOpenSplit'),
        icon: 'split',
        shortcut: 'Shift+↵',
        run: () => {
          closeSessionDialog()
          openSession(session, { split: true })
        },
      })
    }

    if (
      getAgentSessionSurface(session) === 'agents-view'
      && canPinAgentsSession
      && session.workspaceId === activeWorkspaceId
      && session.status !== 'exited'
    ) {
      actions.push({
        id: 'pin',
        label: t('commandPalette.sessionPin'),
        icon: 'pin',
        disabled: Boolean(session.worktreeRoot),
        run: () => {
          closeSessionDialog()
          void pinAgentsSession(session)
        },
      })
    }

    const branch = session.worktreeBranch
    if (branch) {
      actions.push({
        id: 'copy',
        label: t('commandPalette.sessionCopyBranch'),
        icon: 'copy',
        detail: branch,
        run: () => {
          closeSessionDialog()
          void navigator.clipboard.writeText(branch)
        },
      })
    }

    if (getAgentSessionSurface(session) === 'agents-view') {
      actions.push({
        id: 'close',
        label: t('commandPalette.sessionClose'),
        icon: 'close',
        danger: true,
        run: () => {
          closeSessionDialog()
          void closeAgentsSession(session)
        },
      })
    }

    return actions
  }, [
    activeWorkspaceId,
    canOpenSessionInSplit,
    canPinAgentsSession,
    closeAgentsSession,
    closeSessionDialog,
    openSession,
    pinAgentsSession,
    t,
  ])
  const pinSessionTileById = useCallback((tileId: string) => {
    const session = sessions.find((entry) => entry.tileId === tileId)
    if (session) void pinAgentsSession(session)
  }, [sessions, pinAgentsSession])
  const agentSessionTileActions = useMemo<AgentSessionTileActions>(() => ({
    getPinState: (tileId) => {
      const session = sessions.find((entry) => entry.tileId === tileId)
      if (!session || !canPinAgentsSession) return null
      return {
        disabled: session.status === 'exited' || Boolean(session.worktreeRoot),
        title: session.worktreeRoot ? t('agentsView.pinSessionWorktreeDisabled') : t('agentsView.pinSession'),
      }
    },
    pinSessionTile: pinSessionTileById,
  }), [sessions, canPinAgentsSession, pinSessionTileById, t])

  return {
    getSessionActions,
    pinSessionTileById,
    agentSessionTileActions,
  }
}
