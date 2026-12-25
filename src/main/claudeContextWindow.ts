import { promises as fs } from 'node:fs'
import { join } from 'node:path'

const MAX_FILE_BYTES = 1024 * 1024
const DEFAULT_CONTEXT_WINDOW = 200_000
const LONG_CONTEXT_WINDOW = 1_000_000

export interface ClaudeContextWindows {
  bySession: Map<string, { model?: string; contextWindow: number }>
  byModel: Map<string, number>
}

export interface ClaudeContextWindow {
  contextWindow: number
  contextWindowApprox?: boolean
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const string = (value: unknown): string | undefined => typeof value === 'string' && value && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined

// Reads the context window Claude reported to the status line, per session and per model.
export async function readClaudeContextWindows(root: string): Promise<ClaudeContextWindows> {
  const windows: ClaudeContextWindows = { bySession: new Map(), byModel: new Map() }
  let entries
  try { entries = await fs.readdir(root, { withFileTypes: true }) } catch { return windows }
  const captured: Array<{ modifiedAt: number; sessionId?: string; model?: string; contextWindow: number }> = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const path = join(root, entry.name)
    try {
      const stat = await fs.stat(path)
      if (stat.size > MAX_FILE_BYTES) continue
      const payload = record(JSON.parse(await fs.readFile(path, 'utf8')))
      const contextWindow = record(payload.context_window).context_window_size
      if (typeof contextWindow !== 'number' || !Number.isFinite(contextWindow) || contextWindow <= 0) continue
      captured.push({
        modifiedAt: stat.mtimeMs,
        sessionId: string(payload.session_id),
        model: string(record(payload.model).id),
        contextWindow,
      })
    } catch { /* malformed or transient status-line payload */ }
  }
  // Oldest first, so the most recent capture overwrites the others.
  captured.sort((a, b) => a.modifiedAt - b.modifiedAt)
  for (const { sessionId, model, contextWindow } of captured) {
    if (sessionId) windows.bySession.set(sessionId, { model, contextWindow })
    if (model) windows.byModel.set(model, contextWindow)
  }
  return windows
}

// The status line can name the long-context variant with a suffix that transcripts omit.
const baseModel = (model: string | undefined): string | undefined => model?.replace(/\[1m\]$/i, '')

export function resolveClaudeContextWindow(
  sessionId: string,
  model: string | undefined,
  contextTokens: number,
  windows: ClaudeContextWindows,
): ClaudeContextWindow {
  const session = windows.bySession.get(sessionId)
  if (session && (!model || baseModel(session.model) === baseModel(model)) && session.contextWindow >= contextTokens) {
    return { contextWindow: session.contextWindow }
  }
  const modelWindow = model ? windows.byModel.get(model) : undefined
  if (modelWindow !== undefined && modelWindow >= contextTokens) {
    return { contextWindow: modelWindow, contextWindowApprox: true }
  }
  const long = /1m/i.test(model ?? '') || contextTokens > DEFAULT_CONTEXT_WINDOW
  return { contextWindow: long ? LONG_CONTEXT_WINDOW : DEFAULT_CONTEXT_WINDOW, contextWindowApprox: true }
}
