import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AgentTokenBreakdown } from '@shared/types'

export interface OpenCodeUsageStep {
  id: string
  sessionId: string
  directory: string
  /** `${providerID}/${modelID}`, for example `opencode-go/deepseek-v4.1-flash`. */
  model: string
  /** Milliseconds since epoch. */
  time: number
  /** The request came from a subagent session. */
  isSubagent: boolean
  usage: AgentTokenBreakdown
}

const QUERY = `
  select m.id, m.session_id, m.time_created, s.directory, s.parent_id,
    json_extract(m.data, '$.model.id') as model_id,
    json_extract(m.data, '$.model.providerID') as provider_id,
    json_extract(m.data, '$.tokens.input') as input,
    json_extract(m.data, '$.tokens.output') as output,
    json_extract(m.data, '$.tokens.reasoning') as reasoning,
    json_extract(m.data, '$.tokens.cache.read') as cache_read,
    json_extract(m.data, '$.tokens.cache.write') as cache_write
  from session_message m
  join session_v2 s on s.id = m.session_id
  where m.type = 'assistant' and m.time_created >= ? and m.time_created <= ?
`

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function getOpenCodeDataDirectory(homeDirectory = homedir()): string {
  const dataHome = process.env.XDG_DATA_HOME || join(homeDirectory, '.local', 'share')
  return join(dataHome, 'opencode')
}

export function readOpenCodeUsageSteps(from: number, to: number, databasePath?: string): OpenCodeUsageStep[] {
  const path = databasePath ?? join(getOpenCodeDataDirectory(), 'opencode.db')
  if (!existsSync(path)) return []

  let database: DatabaseSync | undefined
  try {
    database = new DatabaseSync(path, { readOnly: true })
    const rows = database.prepare(QUERY).all(from, to)
    const steps: OpenCodeUsageStep[] = []
    for (const row of rows) {
      const usage: AgentTokenBreakdown = {
        input: count(row.input),
        output: count(row.output),
        reasoning: count(row.reasoning),
        cacheRead: count(row.cache_read),
        cacheWrite: count(row.cache_write),
      }
      // Rows with no tokens are failed or interrupted requests, not consumption.
      if (usage.input + usage.output + usage.reasoning + usage.cacheRead + usage.cacheWrite === 0) continue
      const modelId = text(row.model_id)
      const providerId = text(row.provider_id)
      steps.push({
        id: text(row.id),
        sessionId: text(row.session_id),
        directory: text(row.directory),
        model: modelId && providerId ? `${providerId}/${modelId}` : 'unknown',
        time: count(row.time_created),
        isSubagent: row.parent_id !== null && row.parent_id !== undefined,
        usage,
      })
    }
    return steps
  } catch (error) {
    console.warn('[usage] OpenCode usage unavailable', error)
    return []
  } finally {
    try {
      database?.close()
    } catch {
      // The connection is unusable after a failed read; nothing else to release.
    }
  }
}
