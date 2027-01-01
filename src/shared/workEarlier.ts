import type { Work, WorkDecision, WorkNotDone, WorkSnapshot } from './work'

/** Workspaces a decision or a discard touches: its task's one, or all of the work. */
export function entryWorkspaceIds(
  snapshot: Pick<WorkSnapshot, 'works' | 'tasks'>,
  entry: WorkDecision | WorkNotDone,
): string[] {
  const task = entry.taskId ? snapshot.tasks.find((candidate) => candidate.id === entry.taskId) : undefined
  if (task) return [task.workspaceId]
  return snapshot.works.find((work) => work.id === entry.workId)?.workspaceIds ?? []
}

/**
 * A decision that holds for others: accepted, unless what it was about was discarded before it was done; or still to review, once
 * its task is done.
 */
function stands(snapshot: Pick<WorkSnapshot, 'works' | 'tasks'>, decision: WorkDecision): boolean {
  if (decision.areas === undefined || decision.state === 'replaced') return false
  const task = snapshot.tasks.find((candidate) => candidate.id === decision.taskId)
  if (task?.stage === 'done') return true
  if (decision.state !== 'accepted' || task?.stage === 'discarded') return false
  return snapshot.works.find((work) => work.id === decision.workId)?.phase !== 'discarded'
}

/**
 * What other works already settled in the workspaces of this one: decisions that hold for others and stand, and things left
 * out or dismissed that no work did later. Latest first.
 */
export function earlierEntries(
  snapshot: Pick<WorkSnapshot, 'works' | 'tasks' | 'decisions' | 'notDone' | 'includes'>,
  work: Pick<Work, 'id' | 'workspaceIds'>,
): Array<WorkDecision | WorkNotDone> {
  const done = new Set(snapshot.includes.filter((include) => include.doneAt !== undefined).map((include) => include.entryId))
  return [
    ...snapshot.decisions.filter((decision) => stands(snapshot, decision)),
    ...snapshot.notDone.filter((entry) => !done.has(entry.id)),
  ]
    .filter((entry) => entry.workId !== work.id
      && entryWorkspaceIds(snapshot, entry).some((id) => work.workspaceIds.includes(id)))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
}

/** Lowercase and without accents. */
export function searchText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}
