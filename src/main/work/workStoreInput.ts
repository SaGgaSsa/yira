import { ENVIRONMENT_LIMITS, normalizeEnvironmentIds } from '@shared/environments'
import {
  isTaskStopped,
  pendingDependencies,
  WORK_AREAS,
  WORK_LIMITS,
  type Work,
  type WorkArea,
  type WorkAuthor,
  type WorkDecisionInput,
  type WorkDesign,
  type WorkDesignTask,
  type WorkEvidence,
  type WorkStage,
  type WorkTask,
  type WorkTaskData,
} from '@shared/work'
import { normalizeWorkStageBots, type WorkStageBots } from '@shared/workBots'
import { WorkError } from './workStoreContract'

// Input validation. Agents read these messages, so they say what to fix.

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/
const KEY_STOP_WORDS = new Set([
  'los', 'las', 'una', 'uno', 'unos', 'unas', 'del', 'con', 'por', 'para', 'sin', 'que', 'sus',
  'desde', 'hasta', 'entre', 'sobre', 'como',
  'the', 'and', 'for', 'with', 'from', 'into', 'onto', 'off', 'out', 'via', 'per', 'its',
])

export function optionalText(value: unknown, label: string, max: number = WORK_LIMITS.text): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new WorkError(`${label} must be text.`)
  const result = value.replace(/\r\n/g, '\n').trim()
  if (result.length > max) throw new WorkError(`${label} is too long: keep it under ${max} characters.`)
  if (CONTROL_CHARACTERS.test(result)) throw new WorkError(`${label} must not contain control characters.`)
  return result
}

export function requiredText(value: unknown, label: string, max: number = WORK_LIMITS.text): string {
  const result = optionalText(value, label, max)
  if (!result) throw new WorkError(`${label} is required.`)
  return result
}

export function list(value: unknown, label: string, max: number = WORK_LIMITS.listItems): unknown[] {
  if (!Array.isArray(value)) throw new WorkError(`${label} must be a list.`)
  if (value.length > max) throw new WorkError(`${label} has too many items: keep it under ${max}.`)
  return value
}

export function textList(value: unknown, label: string, max?: number): string[] {
  return list(value, label, max).map((item) => requiredText(item, `Each item of ${label}`))
}

const isArea = (value: unknown): value is WorkArea => (WORK_AREAS as readonly unknown[]).includes(value)

/** The areas an agent gave, each once. An empty list says the same as no list. */
export function areaList(value: unknown): WorkArea[] | undefined {
  if (value === undefined || value === null) return undefined
  const areas = Array.isArray(value) ? [...new Set<unknown>(value)] : undefined
  if (!areas || areas.length > WORK_LIMITS.areas || !areas.every(isArea)) {
    throw new WorkError(`areas must list at most ${WORK_LIMITS.areas} of: ${WORK_AREAS.join(', ')}.`)
  }
  return areas.length > 0 ? areas : undefined
}

export function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WorkError(`${label} must be an object.`)
  }
  return value as Record<string, unknown>
}

export function workspaceList(value: unknown): string[] {
  const ids = textList(value, 'workspaceIds', WORK_LIMITS.workspaces)
  if (ids.length === 0) throw new WorkError('Choose at least one workspace.')
  if (new Set(ids).size !== ids.length) throw new WorkError('A workspace is listed twice.')
  return ids
}

export function environmentList(value: unknown): string[] {
  const ids = normalizeEnvironmentIds(value)
  if (!ids) {
    throw new WorkError(`environmentIds must list at most ${ENVIRONMENT_LIMITS.perSession} different environment ids.`)
  }
  return ids
}

export function stageBots(value: unknown): WorkStageBots {
  const bots = normalizeWorkStageBots(value)
  if (!bots) {
    throw new WorkError('bots must give each stage a valid bot id, and each of its workspaces a bot id or null.')
  }
  return bots
}

export function criteriaList(value: unknown): string[] {
  const criteria = textList(value, 'criteria')
  if (criteria.length === 0) throw new WorkError('Add at least one acceptance criterion.')
  return criteria
}

export function decisionFields(input: WorkDecisionInput, author: WorkAuthor) {
  const fields = record(input, 'decision')
  return {
    what: requiredText(fields.what, 'what'),
    why: requiredText(fields.why, 'why'),
    ifWrong: author === 'agent' ? requiredText(fields.ifWrong, 'ifWrong') : optionalText(fields.ifWrong, 'ifWrong'),
  }
}

export function keyBase(title: string): string {
  const words = title.normalize('NFD').replace(/\p{M}/gu, '').split(/[^A-Za-z]+/)
  const word = words.find((candidate) => candidate.length >= 3 && !KEY_STOP_WORDS.has(candidate.toLowerCase()))
  return word ? word.slice(0, 3).toUpperCase() : 'WRK'
}

function findCycle(tasks: readonly WorkDesignTask[]): boolean {
  const byNumber = new Map(tasks.map((task) => [task.number, task]))
  const state = new Map<number, 'visiting' | 'done'>()
  const visit = (number: number): boolean => {
    if (state.get(number) === 'done') return false
    if (state.get(number) === 'visiting') return true
    state.set(number, 'visiting')
    const found = byNumber.get(number)!.dependsOn.some(visit)
    state.set(number, 'done')
    return found
  }
  return tasks.some((task) => visit(task.number))
}

function taskData(value: unknown, label: string, environmentIds: ReadonlySet<string>): WorkTaskData[] {
  if (value === undefined) return []
  const data = list(value, `${label}: data`, ENVIRONMENT_LIMITS.perSession).map((item): WorkTaskData => {
    const fields = record(item, `${label}: each data entry`)
    const environmentId = requiredText(fields.environmentId, `${label}: data environmentId`)
    if (!environmentIds.has(environmentId)) {
      throw new WorkError(`${label}: the environment ${environmentId} is not one of the work.`)
    }
    if (typeof fields.found !== 'boolean') throw new WorkError(`${label}: data found must be true or false.`)
    return { environmentId, found: fields.found, detail: requiredText(fields.detail, `${label}: data detail`) }
  })
  if (new Set(data.map((entry) => entry.environmentId)).size !== data.length) {
    throw new WorkError(`${label}: data lists an environment twice.`)
  }
  return data
}

export function designTasks(
  value: unknown,
  allowedWorkspaces: ReadonlySet<string>,
  environmentIds: ReadonlySet<string>,
): WorkDesignTask[] {
  const items = list(value, 'tasks', WORK_LIMITS.tasksPerDesign)
  if (items.length === 0) throw new WorkError('The design needs at least one task.')
  const tasks = items.map((item): WorkDesignTask => {
    const task = record(item, 'Each task')
    const number = task.number
    if (typeof number !== 'number' || !Number.isInteger(number)) {
      throw new WorkError('Each task needs a whole number.')
    }
    const label = `Task ${number}`
    const workspaceId = requiredText(task.workspaceId, `${label}: workspaceId`)
    if (!allowedWorkspaces.has(workspaceId)) {
      throw new WorkError(
        `${label}: workspace ${workspaceId} is not part of the work. List it in missingWorkspaces or use another.`,
      )
    }
    const criteria = textList(task.criteria, `${label}: criteria`)
    if (criteria.length === 0) throw new WorkError(`${label} needs at least one criterion.`)
    const dependsOn = list(task.dependsOn, `${label}: dependsOn`, WORK_LIMITS.tasksPerDesign)
    const data = taskData(task.data, label, environmentIds)
    return {
      number,
      workspaceId,
      title: requiredText(task.title, `${label}: title`, WORK_LIMITS.title),
      description: optionalText(task.description, `${label}: description`, WORK_LIMITS.longText),
      criteria,
      dependsOn: [...new Set(dependsOn as number[])],
      ...(data.length > 0 ? { data } : {}),
    }
  }).sort((a, b) => a.number - b.number)

  if (tasks.some((task, index) => task.number !== index + 1)) {
    throw new WorkError(`Number the tasks from 1 to ${tasks.length} without gaps or repeats.`)
  }
  const numbers = new Set(tasks.map((task) => task.number))
  for (const task of tasks) {
    const unknown = task.dependsOn.find((number) => !numbers.has(number))
    if (unknown !== undefined) throw new WorkError(`Task ${task.number} depends on a task that does not exist: ${unknown}.`)
  }
  if (findCycle(tasks)) throw new WorkError('The task dependencies form a cycle. Remove one of them.')
  return tasks
}

/** Resolutions of the previous submission survive when the same workspace is asked for again. */
export function missingWorkspaceList(value: unknown, work: Work): WorkDesign['missingWorkspaces'] {
  const missingWorkspaces = list(value, 'missingWorkspaces', WORK_LIMITS.workspaces)
    .map((item): WorkDesign['missingWorkspaces'][number] => {
      const fields = record(item, 'Each missing workspace')
      const workspaceId = requiredText(fields.workspaceId, 'missingWorkspaces: workspaceId')
      const reason = requiredText(fields.reason, 'missingWorkspaces: reason')
      const previous = work.design.missingWorkspaces.find((candidate) => candidate.workspaceId === workspaceId)
      const included = work.workspaceIds.includes(workspaceId)
      if (included && previous?.resolution !== 'added') {
        throw new WorkError(`The workspace ${workspaceId} is already part of the work: remove it from missingWorkspaces.`)
      }
      const resolution = included ? 'added' : previous?.resolution === 'left-out' ? 'left-out' : undefined
      return { workspaceId, reason, ...(resolution ? { resolution } : {}) }
    })
  if (new Set(missingWorkspaces.map((missing) => missing.workspaceId)).size !== missingWorkspaces.length) {
    throw new WorkError('A missing workspace is listed twice.')
  }
  return missingWorkspaces
}

export function evidenceList(value: unknown): WorkEvidence[] {
  return list(value, 'evidence').map((item) => {
    const fields = record(item, 'Each evidence')
    return {
      criterion: requiredText(fields.criterion, 'evidence: criterion'),
      evidence: requiredText(fields.evidence, 'evidence: evidence'),
      ...(fields.needsUser === true ? { needsUser: true as const } : {}),
    }
  })
}

export const isActive = (work: Work): boolean => work.phase !== 'done' && work.phase !== 'discarded'

export function requireActive(work: Work): Work {
  if (!isActive(work)) throw new WorkError(`The work ${work.key} is ${work.phase} and can no longer change.`)
  return work
}

export function requirePhase(work: Work, phase: Work['phase'], action: string): Work {
  if (work.phase !== phase) {
    throw new WorkError(`Cannot ${action}: the work ${work.key} is in ${work.phase}, not in ${phase}.`)
  }
  return work
}

export function requireNotDiscarded(task: WorkTask | undefined): void {
  if (task?.stage === 'discarded') throw new WorkError(`The task ${task.id} was discarded. Stop working on it.`)
}

/** Which session can be opened: the design one for the work, the others for a task waiting in that stage. */
export function requireSessionStage(
  work: Work,
  stage: WorkStage,
  workspaceId: string,
  task: WorkTask | undefined,
  tasks: readonly WorkTask[],
): void {
  if (stage === 'design') {
    requirePhase(work, 'design', 'open a design session')
    if (task) throw new WorkError('A design session does not belong to a task.')
    return
  }
  if (stage !== 'implement' && stage !== 'test' && stage !== 'review') {
    throw new WorkError(`Sessions cannot be opened for the ${stage} stage.`)
  }
  if (!task) throw new WorkError(`A ${stage} session needs a task.`)
  if (task.workId !== work.id || task.workspaceId !== workspaceId) {
    throw new WorkError(`The task ${task.id} does not belong to this work and workspace.`)
  }
  if (task.stage !== stage) throw new WorkError(`The task ${task.id} is in ${task.stage}, not in ${stage}.`)
  if (isTaskStopped(task)) throw new WorkError(`The task ${task.id} is stopped after failed rounds. Resume it first.`)
  const waiting = stage === 'implement' ? pendingDependencies(task, tasks) : []
  if (waiting.length > 0) throw new WorkError(`The task ${task.id} waits for ${waiting.join(', ')}.`)
}
