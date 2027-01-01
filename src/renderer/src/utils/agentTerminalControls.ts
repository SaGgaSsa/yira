import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import { terminalRuntimeKey } from './terminalRuntimeRegistry'

/** What the mounted terminal of an agent tile can do when asked from outside it, such as from its header. */
export interface AgentTerminalControls {
  /** Ends the agent of a saved tile and launches it again from the tile as it is now; rejects when it cannot. */
  restart: () => Promise<void>
  /** Attaches again to a session whose agent the main process restarted. */
  reconnect: () => Promise<void>
}

const mounted = new Map<string, AgentTerminalControls>()

export function registerAgentTerminal(target: TerminalSessionTarget, controls: AgentTerminalControls): () => void {
  const key = terminalRuntimeKey(target)
  mounted.set(key, controls)
  return () => {
    if (mounted.get(key) === controls) mounted.delete(key)
  }
}

export function getAgentTerminal(target: TerminalSessionTarget): AgentTerminalControls | undefined {
  return mounted.get(terminalRuntimeKey(target))
}
