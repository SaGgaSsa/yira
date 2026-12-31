import type { AgentActiveSession } from '@shared/types'
import {
  WORK_LIMITS,
  isTaskFinished,
  isTaskStopped,
  openQuestionsOf,
  pendingDependencies,
  pendingForUser,
  type Work,
  type WorkDecision,
  type WorkMessage,
  type WorkNotDone,
  type WorkPending,
  type WorkQuestion,
  type WorkSession,
  type WorkSnapshot,
  type WorkStage,
  type WorkTask,
} from '@shared/work'

export type WorkTone = 'accent' | 'warning' | 'success' | 'danger' | 'muted'

/** `key` is relative to `work.status`; `count` and `tasks` fill its placeholders. */
export interface WorkTaskStatus {
  key: string
  tone: WorkTone
  count?: number
  tasks?: string
}

export interface LiveWorkSession {
  record: WorkSession
  live: AgentActiveSession
}

export interface WorkFilters {
  workspaceId: string
  workId: string
  stage: WorkStage | ''
}

export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}

export function findLiveSession(
  target: { workspaceId: string; tileId: string },
  sessions: readonly AgentActiveSession[],
): AgentActiveSession | undefined {
  return sessions.find((session) => (
    session.status !== 'exited' && session.workspaceId === target.workspaceId && session.tileId === target.tileId
  ))
}

/** Live sessions of a task, or the design sessions of the work without `taskId`. Latest first. */
export function liveWorkSessions(
  snapshot: WorkSnapshot,
  sessions: readonly AgentActiveSession[],
  workId: string,
  taskId?: string,
): LiveWorkSession[] {
  return snapshot.sessions
    .filter((record) => record.workId === workId && record.taskId === taskId
      && (taskId !== undefined || record.stage === 'design'))
    .flatMap((record) => {
      const live = findLiveSession(record, sessions)
      return live ? [{ record, live }] : []
    })
    .sort((left, right) => right.record.openedAt.localeCompare(left.record.openedAt))
}

/** Yira needs a moment to deliver a message; until then it does not count as held. */
export const MESSAGE_GRACE_MS = 5_000

/**
 * Messages Yira cannot deliver on its own: their session is closed or its prompt has unsent text.
 * While the agent works or asks something, the message arrives by itself afterwards.
 */
export function undeliveredMessages(
  snapshot: WorkSnapshot,
  sessions: readonly AgentActiveSession[],
  now: number,
  workId?: string,
): WorkMessage[] {
  const active = new Set(snapshot.works.filter(isWorkActive).map((work) => work.id))
  return snapshot.messages.filter((message) => {
    if (message.deliveredAt || !active.has(message.workId)) return false
    if (workId !== undefined && message.workId !== workId) return false
    if (now - Date.parse(message.createdAt) < MESSAGE_GRACE_MS) return false
    const status = findLiveSession(message, sessions)?.status
    return status !== 'working' && status !== 'needs-input'
  })
}

export function taskStatus(
  task: WorkTask,
  snapshot: WorkSnapshot,
  sessions: readonly AgentActiveSession[],
): WorkTaskStatus {
  if (task.stage === 'done') return { key: 'done', tone: 'success' }
  if (task.stage === 'discarded') return { key: 'discarded', tone: 'muted' }
  if (isTaskStopped(task)) return { key: 'stopped', tone: 'warning' }
  const questions = openQuestionsOf(task.id, snapshot.questions)
  if (questions.length > 0) return { key: 'waitingAnswers', tone: 'warning', count: questions.length }
  const dependencies = task.stage === 'implement' ? pendingDependencies(task, snapshot.tasks) : []
  if (dependencies.length > 0) return { key: 'waitingTasks', tone: 'muted', tasks: dependencies.join(', ') }
  const current = liveWorkSessions(snapshot, sessions, task.workId, task.id)
    .find(({ record }) => record.stage === task.stage)
  if (current?.live.status === 'working') return { key: 'agentWorking', tone: 'accent' }
  if (task.stage === 'test') return { key: 'checkTest', tone: 'warning' }
  if (task.stage === 'review') return { key: 'checkReview', tone: 'warning' }
  if (current?.live.status === 'needs-input') return { key: 'agentWaiting', tone: 'warning' }
  if (current?.live.status === 'error') return { key: 'agentFailed', tone: 'danger' }
  if (current) return { key: 'agentFinished', tone: 'muted' }
  return { key: 'ready', tone: 'muted' }
}

export function isWorkActive(work: Pick<Work, 'phase'>): boolean {
  return work.phase !== 'done' && work.phase !== 'discarded'
}

export function worksInWorkspace(works: readonly Work[], workspaceId: string): Work[] {
  return works.filter((work) => !workspaceId || work.workspaceIds.includes(workspaceId))
}

export function pendingInWorkspace(snapshot: WorkSnapshot, workspaceId: string): WorkPending[] {
  const ids = new Set(worksInWorkspace(snapshot.works, workspaceId).map((work) => work.id))
  return pendingForUser(snapshot).filter((pending) => ids.has(pending.workId))
}

export function approvalBlocker(
  work: Pick<Work, 'id' | 'design' | 'workspaceIds'>,
  questions: readonly WorkQuestion[],
): 'blockedNotSubmitted' | 'blockedQuestions' | 'blockedMissing' | 'blockedOutside' | null {
  if (work.design.status !== 'submitted') return 'blockedNotSubmitted'
  const asked = questions.some((question) => (
    question.workId === work.id && question.stage === 'design' && question.answer === undefined
  ))
  if (asked) return 'blockedQuestions'
  if (work.design.missingWorkspaces.some((missing) => !missing.resolution)) return 'blockedMissing'
  // A workspace left out may still have proposed tasks; only a new design removes them.
  return work.design.tasks.some((task) => !work.workspaceIds.includes(task.workspaceId)) ? 'blockedOutside' : null
}

export function splitLines(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter(Boolean)
}

export function startBlocker(input: {
  title: string
  objective: string
  criteria: readonly string[]
  workspaceIds: readonly string[]
}): 'missingTitle' | 'missingObjective' | 'missingCriteria' | 'tooManyCriteria' | 'missingWorkspaces' | null {
  if (!input.title.trim()) return 'missingTitle'
  if (!input.objective.trim()) return 'missingObjective'
  if (input.criteria.length === 0) return 'missingCriteria'
  if (input.criteria.length > WORK_LIMITS.listItems) return 'tooManyCriteria'
  return input.workspaceIds.length === 0 ? 'missingWorkspaces' : null
}

/** Workspaces a decision or a discard touches: its task's one, or all of the work. */
export function entryWorkspaceIds(snapshot: WorkSnapshot, entry: WorkDecision | WorkNotDone): string[] {
  const task = entry.taskId ? snapshot.tasks.find((candidate) => candidate.id === entry.taskId) : undefined
  if (task) return [task.workspaceId]
  return snapshot.works.find((work) => work.id === entry.workId)?.workspaceIds ?? []
}

export interface DecisionFollowUp {
  /** What has to be created to put a changed decision into practice. */
  kind: 'task' | 'work'
  /** Why it is needed; a key of `work.decisions`. */
  reason: 'taskFinished' | 'workFinished' | 'noTask'
  /** False when an unfinished task can still pick the change up. */
  suggested: boolean
}

/** Null when the session that took the decision is told about the change and applies it. */
export function decisionFollowUp(
  snapshot: WorkSnapshot,
  decision: Pick<WorkDecision, 'workId' | 'taskId'>,
): DecisionFollowUp | null {
  const work = snapshot.works.find((candidate) => candidate.id === decision.workId)
  if (!work) return null
  if (!isWorkActive(work)) return { kind: 'work', reason: 'workFinished', suggested: true }
  if (work.phase !== 'tasks') return null
  const tasks = snapshot.tasks.filter((task) => task.workId === work.id)
  if (decision.taskId === undefined) return { kind: 'task', reason: 'noTask', suggested: tasks.every(isTaskFinished) }
  const task = tasks.find((candidate) => candidate.id === decision.taskId)
  return task && !isTaskFinished(task) ? null : { kind: 'task', reason: 'taskFinished', suggested: true }
}

export function filterEntries<Entry extends WorkDecision | WorkNotDone>(
  snapshot: WorkSnapshot,
  entries: readonly Entry[],
  filters: WorkFilters,
): Entry[] {
  return entries.filter((entry) => (
    (!filters.workId || entry.workId === filters.workId)
    && (!filters.stage || entry.stage === filters.stage)
    && (!filters.workspaceId || entryWorkspaceIds(snapshot, entry).includes(filters.workspaceId))
  ))
}

export type FinishedResultFilter = 'all' | 'done' | 'discarded'

/** Lowercase and without accents. */
function searchText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Done and discarded works that have every word of the query, latest first. */
export function filterFinishedWorks(
  snapshot: WorkSnapshot,
  works: readonly Work[],
  { query, result }: { query: string; result: FinishedResultFilter },
): Work[] {
  const words = searchText(query).split(/\s+/).filter(Boolean)
  return works
    .filter((work) => {
      if (result !== 'all' && work.phase !== result) return false
      const tasks = snapshot.tasks.filter((task) => task.workId === work.id)
      const text = searchText([
        work.title, work.key, work.objective, work.discardReason ?? '',
        ...tasks.flatMap((task) => [task.id, task.title]),
      ].join('\n'))
      return words.every((word) => text.includes(word))
    })
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

/** Time for today, date and time for anything older. */
export function formatWorkTime(at: string, now = new Date()): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString([], time)
    : date.toLocaleString([], { day: '2-digit', month: '2-digit', ...time })
}
