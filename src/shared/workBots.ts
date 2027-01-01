import { isValidBotId } from './bots'

/** Stages an agent session does, so a bot can do them. */
export const WORK_BOT_STAGES = ['design', 'implement', 'test', 'review'] as const
export type WorkBotStage = typeof WORK_BOT_STAGES[number]

export interface WorkStageBot {
  /** Absent: a regular agent. */
  botId?: string
  /** Workspaces with another choice; null is a regular agent there. The design covers every workspace and has none. */
  workspaces?: Record<string, string | null>
}

/** The bot of each stage. Without one, the user opens a regular agent. */
export type WorkStageBots = Partial<Record<WorkBotStage, WorkStageBot>>

const MAX_WORKSPACES = 200
const MAX_WORKSPACE_ID_LENGTH = 128

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Null when it is not valid. Stages and workspaces that say nothing are left out. */
export function normalizeWorkStageBots(value: unknown): WorkStageBots | null {
  if (!isRecord(value)) return null
  const result: WorkStageBots = {}
  for (const stage of WORK_BOT_STAGES) {
    const entry = value[stage]
    if (entry === undefined) continue
    if (!isRecord(entry)) return null
    const { botId, workspaces = {} } = entry
    if (botId !== undefined && !isValidBotId(botId)) return null
    if (!isRecord(workspaces)) return null
    const overrides = Object.entries(workspaces)
    if (overrides.length > MAX_WORKSPACES) return null
    for (const [workspaceId, override] of overrides) {
      if (!workspaceId || workspaceId.length > MAX_WORKSPACE_ID_LENGTH) return null
      if (override !== null && !isValidBotId(override)) return null
    }
    const kept = stage === 'design' ? [] : overrides as Array<[string, string | null]>
    if (botId === undefined && kept.length === 0) continue
    result[stage] = {
      ...(botId === undefined ? {} : { botId }),
      ...(kept.length > 0 ? { workspaces: Object.fromEntries(kept) } : {}),
    }
  }
  return result
}

/** Id of the bot that does a stage, which may have been deleted since; undefined for a regular agent. */
export function assignedBotId(
  bots: WorkStageBots | undefined,
  stage: WorkBotStage,
  workspaceId?: string,
): string | undefined {
  const entry = bots?.[stage]
  const override = workspaceId === undefined ? undefined : entry?.workspaces?.[workspaceId]
  return override === undefined ? entry?.botId : override ?? undefined
}
