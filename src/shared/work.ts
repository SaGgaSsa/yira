import type { AgentProvider } from './types'

/** Stages a work goes through. Define, design and close belong to the work; the rest, to each task. */
export const WORK_STAGES = ['define', 'design', 'implement', 'test', 'review', 'close'] as const
export type WorkStage = typeof WORK_STAGES[number]

/** `short` skips design and review: the user creates the tasks. */
export type WorkFlow = 'full' | 'short'
export type WorkPhase = 'define' | 'design' | 'tasks' | 'done' | 'discarded'
export type WorkTaskStage = 'implement' | 'test' | 'review' | 'done' | 'discarded'
export type WorkAuthor = 'user' | 'agent'

export const WORK_LIMITS = {
  title: 140,
  text: 4_000,
  longText: 20_000,
  listItems: 20,
  workspaces: 20,
  tasksPerDesign: 30,
  options: 6,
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
  criteria: string[]
  workspaceIds: string[]
  flow: WorkFlow
  phase: WorkPhase
  design: WorkDesign
  discardReason?: string
  createdAt: string
  updatedAt: string
}

export interface WorkEvidence {
  criterion: string
  evidence: string
}

export interface WorkTaskRound {
  stage: 'test' | 'review'
  passed: boolean
  note: string
  at: string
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
  answer?: string
  answeredAt?: string
  createdAt: string
  /** Tasks that wait for the answer; empty when the design session asked. */
  taskIds: string[]
}

export interface WorkDecision {
  id: string
  workId: string
  taskId?: string
  stage: WorkStage
  what: string
  why: string
  /** Cost of changing it later. */
  ifWrong: string
  author: WorkAuthor
  state: 'to-review' | 'accepted' | 'replaced'
  replacedBy?: string
  createdAt: string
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

/** An agent session Yira opened for a work or one of its tasks. */
export interface WorkSession {
  tileId: string
  workspaceId: string
  provider: AgentProvider
  workId: string
  taskId?: string
  stage: WorkStage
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
  sessions: WorkSession[]
  messages: WorkMessage[]
}

export const EMPTY_WORK_SNAPSHOT: WorkSnapshot = {
  works: [], tasks: [], questions: [], decisions: [], notDone: [], sessions: [], messages: [],
}

// Inputs

export interface WorkCreateInput {
  title: string
  objective: string
  criteria: string[]
  workspaceIds: string[]
  flow: WorkFlow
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
}

export interface WorkDesignInput {
  summary: string
  contract: string
  tasks: WorkDesignTask[]
  missingWorkspaces: Array<{ workspaceId: string; reason: string }>
}

export interface WorkSessionOpenInput {
  workId: string
  /** Absent for the design session. */
  taskId?: string
  provider?: AgentProvider
  /** Run the task in a new worktree. */
  worktree?: boolean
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
