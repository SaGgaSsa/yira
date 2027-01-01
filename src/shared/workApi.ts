import type { AgentSessionCreateResult } from './types'
import type {
  Work,
  WorkCreateInput,
  WorkDecision,
  WorkDecisionInput,
  WorkEvent,
  WorkQuestion,
  WorkSessionOpenInput,
  WorkSnapshot,
  WorkTask,
  WorkTaskCreateInput,
  WorkUpdateInput,
} from './work'

export const WORK_CALL_CHANNEL = 'work:call'
export const WORK_CHANGED_CHANNEL = 'work:changed'

/** What the interface can do with the registry. Agents use the MCP tools instead. */
export interface WorkActions {
  snapshot(): Promise<WorkSnapshot>
  events(workId: string): Promise<WorkEvent[]>
  createWork(input: WorkCreateInput): Promise<Work>
  updateWork(workId: string, patch: WorkUpdateInput): Promise<Work>
  /** An image of the work as a data URL. */
  readImage(workId: string, number: number): Promise<string>
  startWork(workId: string): Promise<Work>
  resolveMissingWorkspace(workId: string, workspaceId: string, resolution: 'added' | 'left-out'): Promise<Work>
  approveDesign(workId: string): Promise<Work>
  requestDesignChanges(workId: string, feedback: string): Promise<Work>
  createTask(input: WorkTaskCreateInput): Promise<WorkTask>
  recordTaskResult(taskId: string, result: { passed: boolean; note: string }): Promise<WorkTask>
  resumeTask(taskId: string): Promise<WorkTask>
  discardTask(taskId: string, reason: string, resumeWhen: string): Promise<WorkTask>
  answerQuestion(questionId: string, answer: string): Promise<WorkQuestion>
  recordUserDecision(workId: string, input: WorkDecisionInput): Promise<WorkDecision>
  /**
   * `replaceEarlier`: the decision goes against one of another work, and takes its place there too. Without it both stand.
   */
  acceptDecision(decisionId: string, replaceEarlier?: boolean): Promise<WorkDecision>
  replaceDecision(decisionId: string, input: WorkDecisionInput): Promise<WorkDecision>
  /** Adds pending entries to a work in progress. */
  includePending(workId: string, entryIds: string[]): Promise<Work>
  /** Takes an entry out of its work; it is pending again. */
  releasePending(entryId: string): Promise<void>
  dismissPending(entryId: string): Promise<void>
  restorePending(entryId: string): Promise<void>
  /** `donePending`: included entries that were done. The rest are pending again. */
  closeWork(workId: string, donePending?: string[]): Promise<Work>
  discardWork(workId: string, reason: string): Promise<Work>
  openSession(input: WorkSessionOpenInput): Promise<AgentSessionCreateResult>
  /** Sends a pending message even when the terminal has unsent text. */
  deliverMessage(messageId: string): Promise<void>
}

export type WorkActionName = keyof WorkActions

export const WORK_ACTION_NAMES = [
  'snapshot', 'events', 'createWork', 'updateWork', 'readImage', 'startWork', 'resolveMissingWorkspace',
  'approveDesign',
  'requestDesignChanges', 'createTask', 'recordTaskResult', 'resumeTask', 'discardTask', 'answerQuestion',
  'recordUserDecision', 'acceptDecision', 'replaceDecision', 'includePending', 'releasePending',
  'dismissPending', 'restorePending', 'closeWork',
  'discardWork', 'openSession', 'deliverMessage',
] as const satisfies readonly WorkActionName[]

export interface WorkApi extends WorkActions {
  onChanged(callback: () => void): () => void
}
