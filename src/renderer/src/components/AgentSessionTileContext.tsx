import React from 'react'
import type { Environment } from '@shared/environments'
import type { TileState } from '@shared/types'
import { isAgentSessionTile } from '@/utils/agentSessionTiles'

export interface AgentSessionTilePinState {
  disabled: boolean
  title: string
}

export interface AgentTileEnvironmentState {
  /** The ones that can be chosen in the workspace of the tile. */
  offered: Environment[]
  /** The ones of the session; a null name is one that is not in Settings any more. */
  selected: Array<{ id: string; name: string | null }>
  fromWork: boolean
  /** Whether restarting the agent keeps its conversation. */
  resumes: boolean
  applying: boolean
}

export interface AgentTileEnvironments {
  /** Null when the tile has nothing to show about environments. */
  getState: (tile: TileState) => AgentTileEnvironmentState | null
  /** Restarts the agent of the tile with these environments. */
  apply: (tile: TileState, environmentIds: string[]) => Promise<void>
}

export interface AgentSessionTileActions {
  /** Pin state of a temporary session tile; null hides the pin action. */
  getPinState: (tileId: string) => AgentSessionTilePinState | null
  pinSessionTile: (tileId: string) => void
  environments?: AgentTileEnvironments
}

export const AgentSessionTileContext = React.createContext<AgentSessionTileActions | null>(null)

export interface AgentSessionTileButtonProps {
  temporary?: boolean
  onPin?: () => void
  pinDisabled?: boolean
  pinTitle?: string
}

/** Props for TileActionButtons when `tile` is a temporary agent session. */
export function useAgentSessionTileButtons(tile: TileState): AgentSessionTileButtonProps {
  const context = React.useContext(AgentSessionTileContext)
  if (!isAgentSessionTile(tile)) return {}

  const pinState = context?.getPinState(tile.id) ?? null
  return {
    temporary: true,
    onPin: context && pinState ? () => context.pinSessionTile(tile.id) : undefined,
    pinDisabled: pinState?.disabled,
    pinTitle: pinState?.title,
  }
}
