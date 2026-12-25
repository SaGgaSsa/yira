import { useEffect, useState } from 'react'
import type { AgentProvider, AgentUsageSnapshot } from '@shared/types'

/** Usage snapshot shown in the top bar, reloaded when the workspace's agent provider changes. */
export function useAgentUsage(agentProvider: AgentProvider | undefined): AgentUsageSnapshot | null {
  const [agentUsage, setAgentUsage] = useState<AgentUsageSnapshot | null>(null)

  useEffect(() => {
    let active = true
    void window.electron.agents.usageSnapshot().then((snapshot) => {
      if (active) setAgentUsage(snapshot)
    }).catch(() => {
      if (active) setAgentUsage(null)
    })
    const unsubscribe = window.electron.agents.onUsageChanged(setAgentUsage)
    return () => {
      // A late answer for the previous provider must not replace the current one.
      active = false
      unsubscribe()
    }
  }, [agentProvider])

  return agentUsage
}
