import type { AgentProvider } from '@shared/types'
import type {
  Work,
  WorkArea,
  WorkCreateInput,
  WorkDecision,
  WorkDecisionInput,
  WorkDecisionLink,
  WorkDesignInput,
  WorkEvent,
  WorkEvidence,
  WorkMessage,
  WorkNotDone,
  WorkNotDoneInput,
  WorkQuestion,
  WorkQuestionInput,
  WorkReport,
  WorkReportInput,
  WorkReportResult,
  WorkSession,
  WorkSnapshot,
  WorkStage,
  WorkTask,
  WorkTaskCreateInput,
  WorkTrial,
  WorkTrialInput,
  WorkUpdateInput,
} from '@shared/work'

/** Expected failure with a message the user or the agent can act on. */
export class WorkError extends Error {
  readonly name = 'WorkError'
}

/** Characters of an entry id that agents are shown, and the fewest that stand for the whole one. */
export const SHORT_ID_LENGTH = 8

export const TRIAL_OUTCOMES: readonly WorkTrial['outcome'][] = ['passed', 'failed', 'not-tried']

export const REPORT_OUTCOMES: readonly WorkReportResult['outcome'][] = [...TRIAL_OUTCOMES, 'note']

/** How one result of a report reads to an agent. */
export function reportLine({ outcome, subject, detail }: WorkReportResult): string {
  return `${outcome === 'not-tried' ? 'not tried' : outcome}: ${subject}\n${detail}`.replace(/\n/g, '\n  ')
}

/** What an implementer has to read of a report: what failed and the notes. */
export function findingLines(report: WorkReport | undefined): string[] {
  return (report?.results ?? [])
    .filter(({ outcome }) => outcome === 'failed' || outcome === 'note')
    .map(reportLine)
}

/** How the result of one environment reads to an agent. */
export function trialLine({ environmentName, outcome, detail }: WorkTrial): string {
  return `${environmentName}: ${outcome === 'not-tried' ? 'not tried' : outcome}. ${detail.replace(/\n/g, '\n  ')}`
}

export interface WorkSessionInput {
  tileId: string
  workspaceId: string
  provider: AgentProvider
  botId?: string
  botName?: string
  workId: string
  taskId?: string
  stage: WorkStage
  environmentId?: string
  worktreeRoot?: string
}

/**
 * Local registry of works. Every call but `readImage` is synchronous, validates its input and runs in one
 * transaction; a rejected call throws WorkError and changes nothing. Each change adds an event.
 */
export interface WorkStore {
  snapshot(): WorkSnapshot
  /** Newest first. */
  events(workId: string, limit?: number): WorkEvent[]
  /** Called after each committed change. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
  close(): void

  // User actions
  createWork(input: WorkCreateInput): Work
  updateWork(workId: string, patch: WorkUpdateInput): Work
  /** An image of the work as a data URL. */
  readImage(workId: string, number: number): Promise<string>
  startWork(workId: string): Work
  resolveMissingWorkspace(workId: string, workspaceId: string, resolution: 'added' | 'left-out'): Work
  approveDesign(workId: string): Work
  requestDesignChanges(workId: string, feedback: string): Work
  createTask(input: WorkTaskCreateInput): WorkTask
  recordTaskResult(taskId: string, result: { passed: boolean; note: string }): WorkTask
  /** Clears the failed rounds of a stopped task. */
  resumeTask(taskId: string): WorkTask
  discardTask(taskId: string, reason: string, resumeWhen: string): WorkTask
  answerQuestion(questionId: string, answer: string): WorkQuestion
  recordUserDecision(workId: string, input: WorkDecisionInput): WorkDecision
  /**
   * `replaceEarlier`: the decision goes against one of another work, and takes its place there too. Without it both stand.
   */
  acceptDecision(decisionId: string, replaceEarlier?: boolean): WorkDecision
  /** Records the user's decision in place of this one and returns the new decision. */
  replaceDecision(decisionId: string, input: WorkDecisionInput): WorkDecision
  /** Adds pending entries to a work in progress. */
  includePending(workId: string, entryIds: string[]): Work
  /** Takes an entry out of its work; it is pending again. */
  releasePending(entryId: string): void
  /** Also for entries of finished works. Repeating either call changes nothing. */
  dismissPending(entryId: string): void
  restorePending(entryId: string): void
  /** `donePending`: included entries that were done. The rest are pending again. */
  closeWork(workId: string, donePending?: string[]): Work
  discardWork(workId: string, reason: string): Work

  // Sessions
  /** Null when Yira did not open this session for a work, or that work is finished. */
  getSession(workspaceId: string, tileId: string): WorkSession | null
  registerSession(input: WorkSessionInput): WorkSession
  removeSession(workspaceId: string, tileId: string): void
  pendingMessages(): WorkMessage[]
  markMessageDelivered(messageId: string): void

  // Agent actions; the session says which work, task and stage they belong to
  addQuestion(session: WorkSession, input: WorkQuestionInput): WorkQuestion
  /** The session waits for a question another one already asked in the same work. */
  joinQuestion(session: WorkSession, questionId: string): WorkQuestion
  /** `link`: only to what `earlierEntries` gives for the work of the session; its id may be abbreviated. */
  addDecision(session: WorkSession, input: WorkDecisionInput & { areas?: WorkArea[]; link?: WorkDecisionLink }): WorkDecision
  addNotDone(session: WorkSession, input: WorkNotDoneInput): WorkNotDone
  submitDesign(session: WorkSession, input: WorkDesignInput): Work
  /** Result of a test session in its environment; it replaces the previous one of that environment. */
  submitTrial(session: WorkSession, input: WorkTrialInput): WorkTask
  /**
   * Result of a review, or of a test without environment. Without a failure it waits for the user; with one the task
   * goes back to implement.
   */
  submitReport(session: WorkSession, input: WorkReportInput): WorkTask
  /** `pendingDone`: included entries this task did. */
  submitTask(
    session: WorkSession,
    input: { evidence: WorkEvidence[]; howToTry?: string; decisions: 'recorded' | 'none'; pendingDone?: string[] },
  ): WorkTask
}
