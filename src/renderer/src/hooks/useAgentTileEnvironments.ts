import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { environmentsForWorkspaces } from '@shared/environments'
import type { Environment } from '@shared/environments'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import type { AgentActiveSession, TerminalAgentMetadata, TileState } from '@shared/types'
import { requestConfirm } from '../components/AppDialogHost'
import type { AgentTileEnvironments } from '../components/AgentSessionTileContext'
import { useCanvasStore } from '../store/canvasStore'
import { getAgentTerminal } from '../utils/agentTerminalControls'
import { destroyTerminalRuntime, type TerminalRuntimeCleanupRegistry } from '../utils/terminalRuntimeCleanup'
import { terminalRuntimeKey } from '../utils/terminalRuntimeRegistry'

/** Terminals of the sessions a work opened: their environments come from the work. */
function useWorkSessionKeys(): ReadonlySet<string> {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    const api = window.electron.work
    if (!api) return
    let active = true
    let latest = 0
    const load = (): void => {
      const request = ++latest
      void api.snapshot()
        .then((snapshot) => {
          if (active && request === latest) setKeys(new Set(snapshot.sessions.map(terminalRuntimeKey)))
        })
        // The Work view says why when the registry cannot be read.
        .catch(() => undefined)
    }
    const unsubscribe = api.onChanged(load)
    load()
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return keys
}

function withEnvironments(agent: TerminalAgentMetadata, environmentIds: readonly string[]): TerminalAgentMetadata {
  const { environmentIds: _previous, ...rest } = agent
  return environmentIds.length > 0 ? { ...rest, environmentIds: [...environmentIds] } : rest
}

function showError(title: string, error: unknown, closeLabel: string): void {
  const message = error instanceof Error ? error.message : String(error)
  void requestConfirm({
    title,
    message: message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''),
    confirmLabel: closeLabel,
    hideCancel: true,
  })
}

interface UseAgentTileEnvironmentsOptions {
  /** Workspace of the tiles on screen. */
  workspaceId: string
  /** Every live agent session. */
  sessions: readonly AgentActiveSession[]
  environments: readonly Environment[]
  /** Without DBX no tile is offered environments; the ones it has still show. */
  dbxEnabled: boolean
  registry: TerminalRuntimeCleanupRegistry
}

/** The environments of each agent tile, and restarting its agent with other ones. */
export function useAgentTileEnvironments({
  workspaceId,
  sessions,
  environments,
  dbxEnabled,
  registry,
}: UseAgentTileEnvironmentsOptions): AgentTileEnvironments {
  const { t } = useTranslation()
  const workSessions = useWorkSessionKeys()
  const [applying, setApplying] = useState<ReadonlySet<string>>(() => new Set())
  const applyingRef = useRef(new Set<string>())
  const offered = useMemo(
    () => dbxEnabled ? environmentsForWorkspaces(environments, [workspaceId]) : [],
    [dbxEnabled, environments, workspaceId],
  )

  const getState = useCallback<AgentTileEnvironments['getState']>((tile) => {
    if (!tile.agent || tile.terminalConnection === 'remote-ssh') return null
    const temporary = tile.agent.surface === 'agents-view'
    const session = sessions.find((entry) => entry.workspaceId === workspaceId && entry.tileId === tile.id)
    const environmentIds = (temporary ? session?.environmentIds : tile.agent.environmentIds) ?? []
    if (environmentIds.length === 0 && offered.length === 0) return null

    const key = terminalRuntimeKey({ workspaceId, tileId: tile.id })
    return {
      offered,
      selected: environmentIds.map((id) => ({
        id,
        name: environments.find((environment) => environment.id === id)?.name ?? null,
      })),
      fromWork: workSessions.has(key),
      resumes: temporary || Boolean(tile.agent.sessionId),
      applying: applying.has(key),
    }
  }, [applying, environments, offered, sessions, workSessions, workspaceId])

  const restartSession = useCallback(async (target: TerminalSessionTarget, environmentIds: string[]) => {
    try {
      await window.electron.agents.setSessionEnvironments({ ...target, environmentIds })
    } catch (error) {
      showError(t('environments.restartErrorTitle'), error, t('common.close'))
      return
    }
    // The agent now runs in another terminal process, and the open one hears nothing from it.
    const terminal = getAgentTerminal(target)
    if (terminal) await terminal.reconnect()
    else await registry.destroy(target, false)
  }, [registry, t])

  const restartTile = useCallback(async (target: TerminalSessionTarget, environmentIds: string[]) => {
    const store = useCanvasStore.getState()
    const previous = store.tiles.find((tile) => tile.id === target.tileId)?.agent
    if (!previous || store.activeWorkspaceId !== target.workspaceId) return
    store.updateTile(target.tileId, { agent: withEnvironments(previous, environmentIds) })
    const terminal = getAgentTerminal(target)
    // Without a terminal on screen, the next one launches from the tile.
    if (!terminal) {
      await destroyTerminalRuntime(registry, target, true, window.electron.terminal.destroyCurrent)
      return
    }
    try {
      await terminal.restart()
    } catch (error) {
      showError(t('environments.restartErrorTitle'), error, t('common.close'))
      const current = useCanvasStore.getState()
      const agent = current.tiles.find((tile) => tile.id === target.tileId)?.agent
      if (!agent || current.activeWorkspaceId !== target.workspaceId) return
      current.updateTile(target.tileId, { agent: withEnvironments(agent, previous.environmentIds ?? []) })
      // A second failure stays written in the tile.
      await getAgentTerminal(target)?.restart().catch(() => undefined)
    }
  }, [registry, t])

  const apply = useCallback(async (tile: TileState, environmentIds: string[]) => {
    const target = { workspaceId, tileId: tile.id }
    const key = terminalRuntimeKey(target)
    const session = sessions.find((entry) => entry.workspaceId === workspaceId && entry.tileId === tile.id)
    if (!tile.agent || workSessions.has(key) || applyingRef.current.has(key)) return

    if (session?.status === 'working') {
      const confirmed = await requestConfirm({
        title: t('environments.restartTitle'),
        message: t('environments.restartWorking'),
        confirmLabel: t('environments.restart'),
        cancelLabel: t('common.cancel'),
      })
      if (!confirmed) return
    }

    applyingRef.current.add(key)
    setApplying(new Set(applyingRef.current))
    try {
      if (tile.agent.surface === 'agents-view') await restartSession(target, environmentIds)
      else await restartTile(target, environmentIds)
    } catch (error) {
      console.error('[useAgentTileEnvironments] Failed to restart the agent:', error)
    } finally {
      applyingRef.current.delete(key)
      setApplying(new Set(applyingRef.current))
    }
  }, [restartSession, restartTile, sessions, t, workSessions, workspaceId])

  return useMemo(() => ({ getState, apply }), [apply, getState])
}
