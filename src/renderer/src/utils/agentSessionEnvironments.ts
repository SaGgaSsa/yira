import { ENVIRONMENT_LIMITS, isEnvironmentId } from '@shared/environments'

// The environments of the last agent session started in each workspace.
const STORAGE_KEY = 'yira.agentSessionEnvironments'

function readAll(): Record<string, unknown> {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

export function readLastEnvironmentIds(workspaceId: string | undefined): string[] {
  const ids = workspaceId ? readAll()[workspaceId] : undefined
  return Array.isArray(ids) ? ids.filter(isEnvironmentId).slice(0, ENVIRONMENT_LIMITS.perSession) : []
}

export function rememberEnvironmentIds(workspaceId: string, environmentIds: string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [workspaceId]: environmentIds }))
  } catch {
    // Without storage the next session starts with none chosen.
  }
}
