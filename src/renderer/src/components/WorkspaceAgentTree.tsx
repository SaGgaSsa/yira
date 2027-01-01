import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EllipsisVertical, Pin } from 'lucide-react'
import type { AgentActiveSession, WorkspaceMetadata } from '@shared/types'
import { useBots } from '@/hooks/useBots'
import { useNow } from '@/hooks/useNow'
import type { WorkSessionLabel } from '@/hooks/useWorkSessionLabels'
import { getAdjacentAgentRow, getAgentRowStep, isAgentTypingKey } from '@/utils/agentListFocus'
import { formatActivityElapsed } from '@/utils/activityPalette'
import { getAgentSessionTitle } from '@/utils/terminalDisplayTitle'
import { keepAgentSessionOrder, pinAgentSessions } from '@/utils/workspaceSidebarSections'
import { BotAvatar } from './botVisuals'

const ELAPSED_REFRESH_MS = 30_000
const AGENT_TILE_DRAG_TYPE = 'application/x-yira-tile-id'

export interface WorkspaceAgentTreeProps {
  workspace: WorkspaceMetadata
  /** Entries must already be filtered and ordered by getWorkspaceAgentEntries. */
  sessions: readonly AgentActiveSession[]
  /** Tile of the agent shown on screen; its row is marked as current. */
  focusedTileId?: string | null
  onOpenAgent: (workspace: WorkspaceMetadata, session: AgentActiveSession) => void
  /** Moves the keyboard focus to the terminal of the agent shown on screen. */
  onFocusAgentTerminal: (session: AgentActiveSession) => void
  /** Tiles kept at the top of their list, in pin order. */
  pinnedTileIds: ReadonlySet<string>
  onTogglePin: (tileId: string) => void
  canDragAgent?: (session: AgentActiveSession) => boolean
  onAgentDragStart?: (session: AgentActiveSession) => void
  agentDragActive?: boolean
  canOpenAgentMenu?: (session: AgentActiveSession) => boolean
  onOpenAgentMenu?: (session: AgentActiveSession, trigger: HTMLElement) => void
  /** Tile whose row menu is open; keeps its button visible and the list order frozen. */
  agentMenuTileId?: string | null
  /** Stage and round of the agents opened from Work, by tile. */
  workLabels?: ReadonlyMap<string, WorkSessionLabel>
}

function getStatusLabel(status: AgentActiveSession['status'], translate: (key: string) => string): string {
  if (status === 'needs-input') return translate('workspaceAgents.statusWaiting')
  if (status === 'done') return translate('workspaceAgents.statusReady')
  if (status === 'error') return translate('workspaceAgents.statusFailed')
  return translate('workspaceAgents.statusWorking')
}

function getStatusDotClass(status: AgentActiveSession['status']): string {
  if (status === 'needs-input') return 'bg-warning'
  if (status === 'done') return 'border-[1.5px] border-text-secondary'
  if (status === 'error') return 'bg-danger'
  return 'bg-activity animate-pulse motion-reduce:animate-none'
}

function StatusDot({ status }: { status: AgentActiveSession['status'] }): React.ReactElement {
  return <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${getStatusDotClass(status)}`} aria-hidden="true" />
}

export function WorkspaceAgentTree({
  workspace,
  sessions,
  focusedTileId = null,
  onOpenAgent,
  onFocusAgentTerminal,
  pinnedTileIds,
  onTogglePin,
  canDragAgent,
  onAgentDragStart,
  agentDragActive = false,
  canOpenAgentMenu,
  onOpenAgentMenu,
  agentMenuTileId = null,
  workLabels,
}: WorkspaceAgentTreeProps): React.ReactElement | null {
  const { t } = useTranslation()
  const now = useNow(ELAPSED_REFRESH_MS)
  const { bots } = useBots()
  const botsById = useMemo(() => new Map(bots.map((bot) => [bot.id, bot])), [bots])
  // While the pointer or focus is on the list, rows keep their place so a click lands where the user aimed. A native drag leaves the list too, and an open row menu keeps the order frozen. Pinning is the exception: the row moves at once.
  const [hovered, setHovered] = useState(false)
  const [focusedWithin, setFocusedWithin] = useState(false)
  const shownIdsRef = useRef<string[]>([])
  const orderFrozen = hovered || focusedWithin || agentDragActive || sessions.some(({ tileId }) => tileId === agentMenuTileId)
  const shownSessions = pinAgentSessions(orderFrozen ? keepAgentSessionOrder(sessions, shownIdsRef.current) : sessions, pinnedTileIds)
  useEffect(() => {
    shownIdsRef.current = shownSessions.map(({ sessionId }) => sessionId)
  })
  if (sessions.length === 0) return null

  // Releasing the row lets a session that is still opening take the focus when it is ready.
  const enterTerminal = (row: HTMLElement, session: AgentActiveSession, shown: boolean): void => {
    row.blur()
    if (shown) onFocusAgentTerminal(session)
    else onOpenAgent(workspace, session)
  }

  const handleRowClick = (event: React.MouseEvent<HTMLButtonElement>, session: AgentActiveSession, shown: boolean): void => {
    // Enter and Space click with detail 0. They and a double click go to the terminal; a single click stays on the list.
    if (event.detail !== 1) {
      enterTerminal(event.currentTarget, session, shown)
      return
    }
    event.currentTarget.focus()
    onOpenAgent(workspace, session)
  }

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, session: AgentActiveSession, shown: boolean): void => {
    const step = getAgentRowStep(event)
    if (step !== null) {
      event.preventDefault()
      const row = getAdjacentAgentRow(event.currentTarget, step)
      row?.focus()
      // The next row can belong to another workspace, so it opens through its own click handler.
      row?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
      return
    }
    if (!isAgentTypingKey(event)) return

    enterTerminal(event.currentTarget, session, shown)
    const input = document.activeElement
    if (!input?.closest('.xterm')) return
    // xterm did not get this keydown. Replay it; keys it leaves alone reach the new focus as native text.
    event.stopPropagation()
    const { key, code, keyCode, location, ctrlKey, altKey, shiftKey, repeat } = event.nativeEvent
    const replay = new KeyboardEvent('keydown', {
      key, code, keyCode, location, ctrlKey, altKey, shiftKey, repeat,
      modifierAltGraph: event.getModifierState('AltGraph'),
      bubbles: true,
      cancelable: true,
    })
    if (!input.dispatchEvent(replay)) event.preventDefault()
  }

  return (
    <div
      className="mt-px flex flex-col gap-px"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocusedWithin(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedWithin(false)
      }}
    >
      {shownSessions.map((session) => {
        const providerName = t(session.provider === 'claude' ? 'agentsView.claude' : 'agentsView.codex')
        const sessionName = getAgentSessionTitle(session) || providerName
        const statusLabel = getStatusLabel(session.status, t)
        const bot = session.botId ? botsById.get(session.botId) : undefined
        const workLabel = workLabels?.get(session.tileId)
        const rowName = [bot?.name, workLabel?.full, sessionName].filter(Boolean).join(' · ')
        const focused = focusedTileId !== null && session.tileId === focusedTileId
        const waiting = session.status === 'needs-input'
        const failed = session.status === 'error'
        const detail = waiting || failed ? session.statusDetail?.trim() : ''
        const statusText = detail ? `${statusLabel} · ${detail}` : statusLabel
        const done = session.status === 'done'
        const nameClass = focused
          ? 'font-medium text-text-display'
          : waiting || failed || done ? 'text-text-primary' : 'text-text-secondary'
        const draggable = canDragAgent?.(session) ?? false
        const menuAvailable = canOpenAgentMenu?.(session) ?? false
        const menuOpen = agentMenuTileId === session.tileId
        const pinned = pinnedTileIds.has(session.tileId)
        const pinLabel = t(pinned ? 'workspaceAgents.unpin' : 'workspaceAgents.pin')
        // The row buttons take the place of the time and the waiting label.
        const reserve = menuOpen ? 'pr-14' : menuAvailable ? 'group-hover:pr-14 group-has-focus-visible:pr-14' : 'group-hover:pr-8 group-has-focus-visible:pr-8'
        const hideTrailing = menuOpen ? 'hidden' : 'group-hover:hidden group-has-focus-visible:hidden'
        const buttonVisibility = menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100'

        return (
          <div
            key={session.sessionId}
            className={`group relative flex min-w-0 transition-colors ${focused ? 'bg-active-bg before:absolute before:inset-y-[5px] before:left-0 before:w-0.5 before:rounded-full before:bg-text-display' : 'hover:bg-hover-bg'}`}
          >
            <button
              type="button"
              data-workspace-agent-session={session.sessionId}
              data-agent-tile-id={session.tileId}
              aria-label={`${rowName}, ${statusText}`}
              aria-current={focused ? 'true' : undefined}
              title={`${rowName} · ${statusText}`}
              draggable={draggable}
              onDragStart={draggable ? (event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData(AGENT_TILE_DRAG_TYPE, session.tileId)
                onAgentDragStart?.(session)
              } : undefined}
              onClick={(event) => handleRowClick(event, session, focused)}
              onKeyDown={(event) => handleRowKeyDown(event, session, focused)}
              className={`flex h-[26px] w-full min-w-0 items-center gap-2 pl-4 pr-3 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive) ${reserve}`}
            >
              <StatusDot status={session.status} />
              {bot && <BotAvatar icon={bot.icon} color={bot.color} size={14} />}
              {workLabel && <span className="max-w-[45%] shrink-0 truncate text-xs text-text-secondary">{workLabel.short}</span>}
              <span className={`min-w-0 flex-1 truncate text-sm ${nameClass}`}>{sessionName}</span>
              {pinned && <Pin size={11} aria-hidden="true" className={`shrink-0 fill-current text-text-secondary ${hideTrailing}`} />}
              {waiting && (
                <span className={`shrink-0 text-[10px] text-warning ${hideTrailing}`}>
                  {t('workspaceAgents.statusWaiting')}
                </span>
              )}
              {failed && (
                <span className={`shrink-0 text-[10px] text-danger ${hideTrailing}`}>
                  {t('workspaceAgents.statusFailed')}
                </span>
              )}
              {done && (
                <span className={`shrink-0 text-[10px] tabular-nums text-text-muted ${hideTrailing}`}>
                  {formatActivityElapsed(session.lastActivityAt, now)}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`absolute top-[3px] flex h-5 w-5 items-center justify-center rounded-sm transition-[opacity,color,background-color] hover:bg-hover-bg hover:text-text-display ${menuAvailable ? 'right-8' : 'right-3'} ${pinned ? 'text-text-display' : 'text-text-secondary'} ${buttonVisibility} focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive)`}
              // Pinning with the mouse must not take the focus away from the terminal.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onTogglePin(session.tileId)}
              aria-label={pinLabel}
              aria-pressed={pinned}
              title={pinLabel}
            >
              <Pin size={13} aria-hidden="true" className={pinned ? 'fill-current' : ''} />
            </button>
            {menuAvailable && (
              <button
                type="button"
                className={`absolute right-3 top-[3px] flex h-5 w-5 items-center justify-center rounded-sm text-text-secondary transition-[opacity,color,background-color] hover:bg-hover-bg hover:text-text-display ${buttonVisibility} focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive)`}
                onClick={(event) => onOpenAgentMenu?.(session, event.currentTarget)}
                aria-label={t('workspaceAgents.actions')}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                title={t('workspaceAgents.actions')}
              >
                <EllipsisVertical size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

export interface WorkspaceAgentSummaryProps {
  needsInputCount: number
  failedCount: number
  doneCount: number
  workingCount: number
}

export function WorkspaceAgentSummary({
  needsInputCount,
  failedCount,
  doneCount,
  workingCount,
}: WorkspaceAgentSummaryProps): React.ReactElement | null {
  const { t } = useTranslation()
  if (needsInputCount <= 0 && failedCount <= 0 && doneCount <= 0 && workingCount <= 0) return null

  const counts: Array<{ status: AgentActiveSession['status']; count: number; label: string }> = [
    { status: 'needs-input', count: needsInputCount, label: t('workspaceAgents.waitingCount', { count: needsInputCount }) },
    { status: 'error', count: failedCount, label: t('workspaceAgents.failedCount', { count: failedCount }) },
    { status: 'done', count: doneCount, label: t('workspaceAgents.readyCount', { count: doneCount }) },
    { status: 'working', count: workingCount, label: t('workspaceAgents.workingCount', { count: workingCount }) },
  ]

  return (
    <span className="flex shrink-0 items-center gap-2">
      {counts.filter(({ count }) => count > 0).map(({ status, count, label }) => (
        <span
          key={status}
          className="inline-flex items-center gap-1 text-[10px] tabular-nums text-text-secondary"
          aria-label={label}
          title={label}
        >
          <StatusDot status={status} />
          {count}
        </span>
      ))}
    </span>
  )
}
