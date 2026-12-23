const AGENT_ROW_SELECTOR = '[data-workspace-agent-session]'

type AgentRowKey = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> & {
  getModifierState?: (key: 'AltGraph') => boolean
}

function getFocusedAgentRow(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const element = document.activeElement as HTMLElement | null
  return element?.matches?.(AGENT_ROW_SELECTOR) ? element : null
}

/** True while the user is moving through the agent list, so opened tiles must not take the focus. */
export function isAgentListFocused(): boolean {
  return getFocusedAgentRow() !== null
}

/** True when the focused agent row belongs to this tile, which the user is then looking at. */
export function isAgentRowFocusedForTile(tileId: string): boolean {
  return getFocusedAgentRow()?.dataset?.agentTileId === tileId
}

/** Offset for a plain up or down arrow; null for any other key. */
export function getAgentRowStep(event: AgentRowKey): -1 | 1 | null {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return null
  if (event.key === 'ArrowUp') return -1
  if (event.key === 'ArrowDown') return 1
  return null
}

/** The row above or below in screen order, across workspaces; null at either end. */
export function getAdjacentAgentRow(row: HTMLElement, step: -1 | 1): HTMLElement | null {
  const rows = Array.from((row.closest('aside') ?? document).querySelectorAll<HTMLElement>(AGENT_ROW_SELECTOR))
  const index = rows.indexOf(row)
  return index === -1 ? null : rows[index + step] ?? null
}

/** Keys that mean the user started writing to the agent. Space and Enter stay with the row button. */
export function isAgentTypingKey(event: AgentRowKey): boolean {
  if (event.metaKey || event.key === ' ') return false
  if (event.ctrlKey && !event.altKey && !event.shiftKey) return event.key.toLowerCase() === 'v'
  if ((event.ctrlKey || event.altKey) && !event.getModifierState?.('AltGraph')) return false
  return event.key.length === 1 || event.key === 'Backspace' || event.key === 'Dead'
}
