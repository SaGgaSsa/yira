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
    return window.electron.agents.onUsageChanged((snapshot) => {
      if (active) setAgentUsage(snapshot)
    })
  }, [agentProvider])

  return agentUsage
}
