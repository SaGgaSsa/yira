import type { AgentActiveSession } from '@shared/types'
import {
  WORK_LIMITS,
  decisionBefore,
  isTaskFinished,
  isTaskStopped,
  openQuestionsOf,
  pendingDependencies,
  pendingForUser,
  type Work,
  type WorkDecision,
  type WorkInclude,
  type WorkMessage,
  type WorkNotDone,
  type WorkPending,
  type WorkQuestion,
  type WorkSession,
  type WorkSnapshot,
  type WorkStage,
  type WorkTask,
} from '@shared/work'
import { entryWorkspaceIds, searchText } from '@shared/workEarlier'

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
  // A test can have one session per environment.
  const ofStage = liveWorkSessions(snapshot, sessions, task.workId, task.id)
    .filter(({ record }) => record.stage === task.stage)
  if (ofStage.some(({ live }) => live.status === 'working')) return { key: 'agentWorking', tone: 'accent' }
  const current = ofStage[0]
  if (task.stage === 'test') return { key: 'checkTest', tone: 'warning' }
  if (task.stage === 'review') return { key: 'checkReview', tone: 'warning' }
  if (current?.live.status === 'needs-input') return { key: 'agentWaiting', tone: 'warning' }
  if (current?.live.status === 'error') return { key: 'agentFailed', tone: 'danger' }
  if (current) return { key: 'agentFinished', tone: 'muted' }
  return { key: 'ready', tone: 'muted' }
}

/**
 * Round of a stage, counted from 1 over the whole task: each test or review starts after the previous one got its
 * result, and each implementation after a failure. With `before` it is the round a session opened then belongs to.
 */
export function taskRound(
  task: Pick<WorkTask, 'rounds'>,
  stage: WorkStage | WorkTask['stage'],
  before?: string,
): number {
  const earlier = before === undefined ? task.rounds : task.rounds.filter((round) => round.at < before)
  if (stage === 'test' || stage === 'review') return earlier.filter((round) => round.stage === stage).length + 1
  return stage === 'implement' ? earlier.filter((round) => !round.passed).length + 1 : 1
}

export interface WorkSessionPlace {
  stage: WorkStage
  round: number
  environmentId?: string
}

/** Stage and round of each work session, by tile. */
export function workSessionPlaces(snapshot: WorkSnapshot): Map<string, WorkSessionPlace> {
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]))
  return new Map(snapshot.sessions.map(({ tileId, taskId, stage, environmentId, openedAt }) => {
    const task = taskId ? tasks.get(taskId) : undefined
    return [tileId, { stage, round: task ? taskRound(task, stage, openedAt) : 1, environmentId }]
  }))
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

/** True for a text that has every word of the query. */
function queryMatcher(query: string): (text: string) => boolean {
  const words = searchText(query).split(/\s+/).filter(Boolean)
  return (text) => {
    const searched = searchText(text)
    return words.every((word) => searched.includes(word))
  }
}

/** Why it was decided, or why it was left out. */
export function entryReason(entry: WorkDecision | WorkNotDone): string {
  return 'state' in entry ? entry.why : entry.reason
}

/** What another work settled that a decision follows or goes against. */
export function linkedEntry(
  snapshot: Pick<WorkSnapshot, 'decisions' | 'notDone'>,
  decision: Pick<WorkDecision, 'link'>,
): WorkDecision | WorkNotDone | undefined {
  const { link } = decision
  if (!link) return undefined
  return snapshot.decisions.find((entry) => entry.id === link.entryId)
    ?? snapshot.notDone.find((entry) => entry.id === link.entryId)
}

function entryText(snapshot: WorkSnapshot, entry: WorkDecision | WorkNotDone): string {
  const work = snapshot.works.find((candidate) => candidate.id === entry.workId)
  const task = snapshot.tasks.find((candidate) => candidate.id === entry.taskId)
  const previous = 'state' in entry ? decisionBefore(snapshot, entry) : undefined
  const linked = 'state' in entry ? linkedEntry(snapshot, entry) : undefined
  return [entry.what, entryReason(entry), previous?.what, linked?.what, work?.title, task?.id, task?.title].join('\n')
}

export function searchEntries<Entry extends WorkDecision | WorkNotDone>(
  snapshot: WorkSnapshot,
  entries: readonly Entry[],
  query: string,
): Entry[] {
  const matches = queryMatcher(query)
  return entries.filter((entry) => matches(entryText(snapshot, entry)))
}

/** A changed decision or something left undone: what can be pending. */
export type PendingEntry =
  | { kind: 'changed'; entry: WorkDecision }
  | { kind: 'left-out'; entry: WorkNotDone }

export type PendingKind = PendingEntry['kind']
export type PendingStatus = 'pending' | 'in-work' | 'done' | 'dismissed'
/** One choice of the Pending list: everything pending, one kind of it, or what is not pending anymore. */
export type PendingShown = 'all' | PendingKind | Exclude<PendingStatus, 'pending'>

export function includeOf(snapshot: WorkSnapshot, entryId: string): WorkInclude | undefined {
  return snapshot.includes.find((include) => include.entryId === entryId)
}

/** Every changed decision and thing left undone, whatever happened with it. Latest first. */
export function changedAndLeftOut(snapshot: WorkSnapshot): PendingEntry[] {
  const changed: PendingEntry[] = snapshot.decisions
    .filter((entry) => entry.pendingAt !== undefined && entry.state !== 'replaced')
    .map((entry) => ({ kind: 'changed', entry }))
  const leftOut: PendingEntry[] = snapshot.notDone.map((entry) => ({ kind: 'left-out', entry }))
  return [...changed, ...leftOut].sort((left, right) => right.entry.createdAt.localeCompare(left.entry.createdAt))
}

export function pendingStatus(snapshot: WorkSnapshot, entry: WorkDecision | WorkNotDone): PendingStatus {
  const include = includeOf(snapshot, entry.id)
  if (include) return include.doneAt ? 'done' : 'in-work'
  return entry.dismissedAt === undefined ? 'pending' : 'dismissed'
}

/** What no work has taken up and the user has not dismissed. Latest first. */
export function pendingEntries(snapshot: WorkSnapshot): PendingEntry[] {
  return changedAndLeftOut(snapshot).filter(({ entry }) => pendingStatus(snapshot, entry) === 'pending')
}

export function showPending(
  snapshot: WorkSnapshot,
  items: readonly PendingEntry[],
  shown: PendingShown,
): PendingEntry[] {
  return items.filter(({ kind, entry }) => {
    const status = pendingStatus(snapshot, entry)
    if (shown === 'all' || shown === 'changed' || shown === 'left-out') {
      return status === 'pending' && (shown === 'all' || kind === shown)
    }
    return status === shown
  })
}

/** Without `workspaceIds` any workspace counts; with an empty list, none does. */
export function filterPending(
  snapshot: WorkSnapshot,
  items: readonly PendingEntry[],
  { workspaceIds, kind, query = '' }: { workspaceIds?: readonly string[]; kind?: PendingKind; query?: string },
): PendingEntry[] {
  const matches = queryMatcher(query)
  return items.filter((item) => (
    (!kind || item.kind === kind)
    && (!workspaceIds || entryWorkspaceIds(snapshot, item.entry).some((id) => workspaceIds.includes(id)))
    && matches(entryText(snapshot, item.entry))
  ))
}

/** Done and discarded works that have every word of the query, latest first. */
export function filterFinishedWorks(
  snapshot: WorkSnapshot,
  works: readonly Work[],
  { query, result }: { query: string; result: FinishedResultFilter },
): Work[] {
  const matches = queryMatcher(query)
  return works
    .filter((work) => {
      if (result !== 'all' && work.phase !== result) return false
      const tasks = snapshot.tasks.filter((task) => task.workId === work.id)
      return matches([
        work.title, work.key, work.objective, work.discardReason ?? '',
        ...tasks.flatMap((task) => [task.id, task.title]),
      ].join('\n'))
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
