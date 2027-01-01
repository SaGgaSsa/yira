import type { AgentPromptImageAttachment, AgentProvider } from './types'
import type { WorkStageBots } from './workBots'

/** Stages a work goes through. Define, design and close belong to the work; the rest, to each task. */
export const WORK_STAGES = ['define', 'design', 'implement', 'test', 'review', 'close'] as const
export type WorkStage = typeof WORK_STAGES[number]

/** `short` skips design and review: the user creates the tasks. */
export type WorkFlow = 'full' | 'short'
export type WorkPhase = 'define' | 'design' | 'tasks' | 'done' | 'discarded'
export type WorkTaskStage = 'implement' | 'test' | 'review' | 'done' | 'discarded'
export type WorkAuthor = 'user' | 'agent'

/** What a decision can be about. */
export const WORK_AREAS = [
  'ui', 'ux', 'rules', 'assets', 'data', 'api', 'server', 'platform', 'security', 'performance', 'code', 'testing', 'infra',
] as const
export type WorkArea = typeof WORK_AREAS[number]

export const WORK_LIMITS = {
  title: 140,
  text: 4_000,
  longText: 20_000,
  listItems: 20,
  workspaces: 20,
  tasksPerDesign: 30,
  options: 6,
  /** Pending entries one work can include. */
  pendingPerWork: 50,
  /** Images attached to the objective of one work. */
  images: 10,
  /** Areas of one decision. */
  areas: 2,
  /** Results in the report of a test or a review. */
  reportResults: 40,
  /** Consecutive failed rounds after which a task stops and waits for the user. */
  failedRounds: 2,
} as const

export interface WorkDesignTask {
  /** Position in the proposal, from 1; `dependsOn` refers to it. */
  number: number
  workspaceId: string
  title: string
  description: string
  criteria: string[]
  dependsOn: number[]
  data?: WorkTaskData[]
}

/** What the design found in one environment to try a task with. */
export interface WorkTaskData {
  environmentId: string
  /** False when there is no case there: one has to be created. */
  found: boolean
  detail: string
}

/** Result of trying a task in one environment. */
export interface WorkTrial {
  environmentId: string
  /** Name at that time: the environment may be renamed or removed. */
  environmentName: string
  outcome: 'passed' | 'failed' | 'not-tried'
  detail: string
  at: string
}

export interface WorkReportResult {
  /** A note does not decide anything. */
  outcome: 'passed' | 'failed' | 'not-tried' | 'note'
  /** The criterion, or what was found. */
  subject: string
  detail: string
}

/** What a test or review session gave for the whole task. */
export interface WorkReport {
  summary: string
  results: WorkReportResult[]
  provider: AgentProvider
  botId?: string
  /** Name at that time: the bot may be renamed or deleted. */
  botName?: string
  at: string
}

export interface WorkMissingWorkspace {
  workspaceId: string
  reason: string
  resolution?: 'added' | 'left-out'
}

export interface WorkDesign {
  status: 'pending' | 'submitted' | 'changes-requested' | 'approved'
  summary: string
  /** How the workspaces connect: endpoints, formats, shared names. */
  contract: string
  tasks: WorkDesignTask[]
  missingWorkspaces: WorkMissingWorkspace[]
  /** What the user asked to change in the last submission. */
  feedback?: string
  submittedAt?: string
  approvedAt?: string
}

export interface Work {
  id: string
  /** Short prefix shown to the user and used by its tasks, such as `CLI`. */
  key: string
  title: string
  objective: string
  /** The objective refers to each one as `[Image #number]`. Yira keeps the files in a folder of the work. */
  images?: AgentPromptImageAttachment[]
  criteria: string[]
  workspaceIds: string[]
  /** Environments the design and the implementation can query. */
  environmentIds?: string[]
  /** The bot of each stage, taken from Settings when the work was created. */
  bots?: WorkStageBots
  flow: WorkFlow
  phase: WorkPhase
  design: WorkDesign
  discardReason?: string
  createdAt: string
  updatedAt: string
}

export interface WorkEvidence {
  criterion: string
  /** With `needsUser`, what to look at. */
  evidence: string
  /** The agent could not verify it: only a person can judge it. */
  needsUser?: true
}

export interface WorkTaskRound {
  stage: 'test' | 'review'
  passed: boolean
  note: string
  at: string
  /** What each environment gave in this round. */
  trials?: WorkTrial[]
  /** What the session of this round reported. */
  report?: WorkReport
}

export interface WorkTask {
  /** `<work key>-<number>`, such as `CLI-1`. Unique across works. */
  id: string
  workId: string
  workspaceId: string
  title: string
  description: string
  criteria: string[]
  /** Task ids of the same work that must be done before this one starts. */
  dependsOn: string[]
  stage: WorkTaskStage
  evidence: WorkEvidence[]
  /** What the user has to open or run to try the result, and what to look at. */
  howToTry?: string
  /** From the approved design. */
  data?: WorkTaskData[]
  /** Results since the task was last submitted, one per environment. */
  trials?: WorkTrial[]
  /** Of the current stage, waiting for the user. One with a failure is not kept here: the task goes back with it. */
  report?: WorkReport
  rounds: WorkTaskRound[]
  /** Failed rounds since the task last passed or the user let it continue. */
  failedRounds: number
  createdAt: string
  updatedAt: string
}

export interface WorkQuestion {
  /** `P<number>`, unique across works. */
  id: string
  workId: string
  stage: WorkStage
  text: string
  context: string
  options: string[]
  recommended?: string
  /** The decision recorded with the answer takes them. */
  areas?: WorkArea[]
  answer?: string
  answeredAt?: string
  createdAt: string
  /** Tasks that wait for the answer; empty when the design session asked. */
  taskIds: string[]
}

/** How a decision of an agent relates to something another work already settled. */
export interface WorkDecisionLink {
  /** Id of a WorkDecision or a WorkNotDone of another work. */
  entryId: string
  relation: 'follows' | 'against'
}

export interface WorkDecision {
  id: string
  workId: string
  taskId?: string
  stage: WorkStage
  what: string
  why: string
  /**
   * What it is about. With areas, the decision holds for other tasks and later works. An empty list is general: it holds
   * for them too and belongs to no area. Absent, it is a detail of its task and other sessions do not get it.
   */
  areas?: WorkArea[]
  /** Cost of changing it later. */
  ifWrong: string
  author: WorkAuthor
  state: 'to-review' | 'accepted' | 'replaced'
  replacedBy?: string
  createdAt: string
  /** Set on a decision of the user whose change no session applies: a work has to put it into practice. */
  pendingAt?: string
  /** Set by the user: the decision stays, and nothing has to be done about it. It can be restored. */
  dismissedAt?: string
  link?: WorkDecisionLink
}

export interface WorkNotDone {
  id: string
  workId: string
  taskId?: string
  stage: WorkStage
  what: string
  reason: string
  resumeWhen: string
  author: WorkAuthor
  createdAt: string
  /** Set by the user: nobody has to take it up. It can be restored. */
  dismissedAt?: string
}

/**
 * A pending entry a work takes up: a changed decision or something left undone. The entry may come from
 * another work and is in one work at a time.
 */
export interface WorkInclude {
  /** Id of a WorkDecision or a WorkNotDone. */
  entryId: string
  workId: string
  /** Task whose session said it did it. The user has the last word when the work closes. */
  reportedBy?: string
  /** Set when the work closes with the entry done. */
  doneAt?: string
}

/** An agent session Yira opened for a work or one of its tasks. */
export interface WorkSession {
  tileId: string
  workspaceId: string
  provider: AgentProvider
  botId?: string
  /** Name when it was opened. */
  botName?: string
  workId: string
  taskId?: string
  stage: WorkStage
  /** The only environment of a test session. */
  environmentId?: string
  /** Folder of the worktree it runs in. */
  worktreeRoot?: string
  openedAt: string
}

/** Text Yira owes to a session: an answer, a failed round or requested design changes. */
export interface WorkMessage {
  id: string
  workspaceId: string
  tileId: string
  workId: string
  questionId?: string
  text: string
  createdAt: string
  deliveredAt?: string
}

export interface WorkEvent {
  id: number
  workId: string
  taskId?: string
  type: string
  author: WorkAuthor
  detail: string
  at: string
}

export interface WorkSnapshot {
  works: Work[]
  tasks: WorkTask[]
  questions: WorkQuestion[]
  decisions: WorkDecision[]
  notDone: WorkNotDone[]
  includes: WorkInclude[]
  sessions: WorkSession[]
  messages: WorkMessage[]
}

export const EMPTY_WORK_SNAPSHOT: WorkSnapshot = {
  works: [], tasks: [], questions: [], decisions: [], notDone: [], includes: [], sessions: [], messages: [],
}

// Inputs

export interface WorkCreateInput {
  title: string
  objective: string
  /**
   * Images saved with `agents.savePromptImage`, which the work copies, or ones it already has. In an update it replaces
   * the whole list.
   */
  images?: AgentPromptImageAttachment[]
  criteria: string[]
  workspaceIds: string[]
  /** In an update it replaces the whole list, at any moment of the work. */
  environmentIds?: string[]
  /** In an update it replaces every stage, at any moment of the work. */
  bots?: WorkStageBots
  flow: WorkFlow
  /** Ids of the pending entries the work takes up. In an update it replaces the whole list. */
  pending?: string[]
}

export type WorkUpdateInput = Partial<Omit<WorkCreateInput, 'flow'>>

export interface WorkTaskCreateInput {
  workId: string
  workspaceId: string
  title: string
  description: string
  criteria: string[]
  dependsOn: string[]
}

export interface WorkDecisionInput { what: string; why: string; ifWrong?: string }
export interface WorkNotDoneInput { what: string; reason: string; resumeWhen: string }

export interface WorkQuestionInput {
  text: string
  context: string
  options: string[]
  recommended?: string
  areas?: WorkArea[]
}

export interface WorkDesignInput {
  summary: string
  contract: string
  tasks: WorkDesignTask[]
  missingWorkspaces: Array<{ workspaceId: string; reason: string }>
}

export interface WorkTrialInput {
  environmentName: string
  outcome: WorkTrial['outcome']
  detail: string
}

export interface WorkReportInput {
  summary: string
  results: WorkReportResult[]
}

export interface WorkSessionOpenInput {
  workId: string
  /** Absent for the design session. */
  taskId?: string
  /** The bot says the provider, so `provider` is ignored with it. */
  botId?: string
  provider?: AgentProvider
  /** Run the task in a new worktree. */
  worktree?: boolean
  /**
   * Only to test: the session works against this environment alone, in its own copy of the code. It can be any
   * environment of the workspace, not only the ones of the work.
   */
  environmentId?: string
}

// Rules shared by the store and the interface

export function nextTaskStage(stage: WorkTaskStage, flow: WorkFlow): WorkTaskStage {
  if (stage === 'implement') return 'test'
  if (stage === 'test') return flow === 'full' ? 'review' : 'done'
  if (stage === 'review') return 'done'
  return stage
}

export function isTaskFinished(task: Pick<WorkTask, 'stage'>): boolean {
  return task.stage === 'done' || task.stage === 'discarded'
}

/** A test or review session is over once it reported or a later round came: the next check starts in a new one. */
export function isCheckOver(
  task: Pick<WorkTask, 'rounds' | 'trials' | 'report'>,
  session: Pick<WorkSession, 'stage' | 'environmentId' | 'openedAt'>,
): boolean {
  if (session.stage !== 'test' && session.stage !== 'review') return false
  const { environmentId, openedAt } = session
  if ((task.rounds.at(-1)?.at ?? '') > openedAt) return true
  const reportedAt = environmentId === undefined
    ? task.report?.at
    : task.trials?.find((trial) => trial.environmentId === environmentId)?.at
  return reportedAt !== undefined && reportedAt >= openedAt
}

/** What a changed decision needs to be put into practice. */
export interface DecisionFollowUp {
  kind: 'task' | 'work'
  /** Why it is needed; a key of `work.decisions`. */
  reason: 'taskFinished' | 'workFinished' | 'noTask'
  /** False when an unfinished task can still pick the change up. */
  suggested: boolean
}

/** Null when the session that took the decision is told about the change and applies it. */
export function decisionFollowUp(
  snapshot: Pick<WorkSnapshot, 'works' | 'tasks'>,
  decision: Pick<WorkDecision, 'workId' | 'taskId'>,
): DecisionFollowUp | null {
  const work = snapshot.works.find((candidate) => candidate.id === decision.workId)
  if (!work) return null
  if (work.phase === 'done' || work.phase === 'discarded') return { kind: 'work', reason: 'workFinished', suggested: true }
  if (work.phase !== 'tasks') return null
  const tasks = snapshot.tasks.filter((task) => task.workId === work.id)
  if (decision.taskId === undefined) return { kind: 'task', reason: 'noTask', suggested: tasks.every(isTaskFinished) }
  const task = tasks.find((candidate) => candidate.id === decision.taskId)
  return task && !isTaskFinished(task) ? null : { kind: 'task', reason: 'taskFinished', suggested: true }
}

/** What the code follows today: changes that nobody applied yet are skipped. */
export function appliedDecision(
  snapshot: Pick<WorkSnapshot, 'decisions' | 'includes'>,
  decision: WorkDecision,
): WorkDecision {
  if (!decision.pendingAt) return decision
  if (snapshot.includes.some((include) => include.entryId === decision.id && include.doneAt !== undefined)) return decision
  return decisionBefore(snapshot, decision) ?? decision
}

/** What the code follows before a change. */
export function decisionBefore(
  snapshot: Pick<WorkSnapshot, 'decisions' | 'includes'>,
  decision: Pick<WorkDecision, 'id'>,
): WorkDecision | undefined {
  const previous = snapshot.decisions.find((candidate) => candidate.replacedBy === decision.id)
  return previous && appliedDecision(snapshot, previous)
}

/** Ids of the unfinished tasks this one waits for. */
export function pendingDependencies(task: WorkTask, tasks: readonly WorkTask[]): string[] {
  return task.dependsOn.filter((id) => {
    const dependency = tasks.find((candidate) => candidate.id === id)
    return dependency !== undefined && !isTaskFinished(dependency)
  })
}

export function openQuestionsOf(taskId: string, questions: readonly WorkQuestion[]): WorkQuestion[] {
  return questions.filter((question) => question.answer === undefined && question.taskIds.includes(taskId))
}

/** The task failed too many rounds in a row and only the user can let it continue. */
export function isTaskStopped(task: Pick<WorkTask, 'stage' | 'failedRounds'>): boolean {
  return task.stage === 'implement' && task.failedRounds >= WORK_LIMITS.failedRounds
}

/** Stage shown for the whole work. Close starts when every task is finished. */
export function workStageOf(work: Pick<Work, 'id' | 'phase'>, tasks: readonly WorkTask[]): WorkStage {
  if (work.phase === 'define') return 'define'
  if (work.phase === 'design') return 'design'
  if (work.phase !== 'tasks') return 'close'
  const own = tasks.filter((task) => task.workId === work.id)
  if (own.length > 0 && own.every(isTaskFinished)) return 'close'
  if (own.some((task) => task.stage === 'implement')) return 'implement'
  return own.some((task) => task.stage === 'test') ? 'test' : own.length > 0 ? 'review' : 'implement'
}

export type WorkPending =
  | { kind: 'question'; workId: string; question: WorkQuestion }
  | { kind: 'design'; workId: string }
  | { kind: 'task-check'; workId: string; task: WorkTask }
  | { kind: 'task-stopped'; workId: string; task: WorkTask }
  | { kind: 'close'; workId: string }

/** Everything that waits for the user, oldest work first. */
export function pendingForUser(snapshot: WorkSnapshot): WorkPending[] {
  const pending: WorkPending[] = []
  for (const work of snapshot.works) {
    if (work.phase === 'done' || work.phase === 'discarded') continue
    for (const question of snapshot.questions) {
      if (question.workId === work.id && question.answer === undefined) {
        pending.push({ kind: 'question', workId: work.id, question })
      }
    }
    if (work.phase === 'design' && work.design.status === 'submitted') pending.push({ kind: 'design', workId: work.id })
    if (work.phase !== 'tasks') continue
    for (const task of snapshot.tasks) {
      if (task.workId !== work.id) continue
      if (task.stage === 'test' || task.stage === 'review') pending.push({ kind: 'task-check', workId: work.id, task })
      else if (isTaskStopped(task)) pending.push({ kind: 'task-stopped', workId: work.id, task })
    }
    if (workStageOf(work, snapshot.tasks) === 'close') pending.push({ kind: 'close', workId: work.id })
  }
  return pending
}
