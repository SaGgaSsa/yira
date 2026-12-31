import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import type { SupportedLanguage } from '@shared/language'
import type { AgentActiveSession, AgentSessionCreateResult } from '@shared/types'
import {
  isTaskFinished,
  type Work,
  type WorkSessionOpenInput,
  type WorkStage,
  type WorkTask,
} from '@shared/work'

import type { AgentSessionLauncher } from '../ipc/agents'
import { WorkError, type WorkStore } from './workStoreContract'

export interface WorkSessionWorkspace {
  id: string
  name: string
  rootFolderPath: string
}

export interface WorkSessionOpenerDependencies {
  store: Pick<WorkStore, 'snapshot' | 'registerSession' | 'removeSession'>
  getLauncher: () => AgentSessionLauncher | null
  getActiveSessions: () => AgentActiveSession[]
  getWorkspaces: () => Promise<WorkSessionWorkspace[]>
  getLanguage: () => SupportedLanguage
  directoryExists?: (path: string) => Promise<boolean>
}

export type WorkSessionOpener = (input: WorkSessionOpenInput) => Promise<AgentSessionCreateResult>

const TASK_STAGE_NAMES: Record<SupportedLanguage, Record<'implement' | 'test' | 'review', string>> = {
  en: { implement: 'implement', test: 'test', review: 'review' },
  es: { implement: 'implementar', test: 'probar', review: 'revisar' },
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

function folderKey(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** The prompt is typed into a shell and its first line titles the session. */
function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
}

function sessionPrompt(language: SupportedLanguage, work: Work, task: WorkTask | undefined): string {
  const stage = TASK_STAGE_NAMES[language][task?.stage === 'test' || task?.stage === 'review' ? task.stage : 'implement']
  const title = oneLine(work.title)
  if (language === 'es') {
    const heading = task
      ? `${task.id}: ${oneLine(task.title)} (trabajo ${work.key}: ${title}; etapa: ${stage})`
      : `Diseño de ${work.key}: ${title}`
    return `${heading}\nEmpieza llamando a la herramienta work_context y responde en español.`
  }
  const heading = task
    ? `${task.id}: ${oneLine(task.title)} (work ${work.key}: ${title}; stage: ${stage})`
    : `Design of ${work.key}: ${title}`
  return `${heading}\nStart by calling the work_context tool, and reply in English.`
}

/** Opens the agent session of a task, or the design session of a work. */
export function createWorkSessionOpener(deps: WorkSessionOpenerDependencies): WorkSessionOpener {
  const directoryExists = deps.directoryExists ?? isDirectory
  /** Sessions being opened, which the registry does not list yet. */
  const opening = new Set<string>()

  /** The design session starts in the first workspace with a folder and reads the others. */
  async function designFolders(
    work: Work,
    workspaces: WorkSessionWorkspace[],
  ): Promise<{ workspaceId: string; addDirectories: string[] }> {
    let workspaceId: string | undefined
    const folders = new Map<string, string>()
    for (const id of work.workspaceIds) {
      const path = workspaces.find((workspace) => workspace.id === id)?.rootFolderPath
      if (!path?.trim() || folders.has(folderKey(path)) || !await directoryExists(path)) continue
      workspaceId ??= id
      folders.set(folderKey(path), path)
    }
    if (workspaceId === undefined) throw new WorkError('No workspace of this work has a folder')
    return { workspaceId, addDirectories: [...folders.values()].slice(1) }
  }

  async function launch(
    input: WorkSessionOpenInput,
    work: Work,
    task: WorkTask | undefined,
    stage: WorkStage,
  ): Promise<AgentSessionCreateResult> {
    const workspaces = await deps.getWorkspaces()
    let workspaceId: string
    let addDirectories: string[] = []
    if (task) {
      if (!workspaces.some((workspace) => workspace.id === task.workspaceId)) {
        throw new WorkError('The workspace of this task no longer exists')
      }
      workspaceId = task.workspaceId
    } else {
      ({ workspaceId, addDirectories } = await designFolders(work, workspaces))
    }

    const launcher = deps.getLauncher()
    if (!launcher) throw new WorkError('Yira is still starting; try again')
    return launcher({
      workspaceId,
      prompt: sessionPrompt(deps.getLanguage(), work, task),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.worktree === true && stage === 'implement' ? { worktree: true } : {}),
    }, {
      beforeLaunch: (target) => {
        deps.store.registerSession({
          tileId: target.tileId,
          workspaceId: target.workspaceId,
          provider: target.provider,
          workId: work.id,
          ...(task ? { taskId: task.id } : {}),
          stage,
        })
      },
      onLaunchFailed: (target) => deps.store.removeSession(target.workspaceId, target.tileId),
      ...(addDirectories.length > 0 ? { addDirectories } : {}),
      ...(stage === 'implement' ? {} : { readOnly: true }),
    })
  }

  return async (input) => {
    const snapshot = deps.store.snapshot()
    const work = snapshot.works.find((candidate) => candidate.id === input.workId)
    if (!work) throw new WorkError('Work not found')
    if (work.phase === 'done' || work.phase === 'discarded') throw new WorkError('This work is finished')

    let task: WorkTask | undefined
    let stage: WorkStage = 'design'
    if (input.taskId !== undefined) {
      task = snapshot.tasks.find((candidate) => candidate.id === input.taskId && candidate.workId === work.id)
      if (!task) throw new WorkError('Task not found')
      if (isTaskFinished(task)) throw new WorkError('This task is finished')
      stage = task.stage as WorkStage
    } else if (work.phase !== 'design') {
      throw new WorkError('This work is not in design')
    }

    const key = JSON.stringify([work.id, task?.id, stage])
    const active = deps.getActiveSessions()
    const running = snapshot.sessions.some((session) => (
      session.workId === work.id
      && session.taskId === task?.id
      && session.stage === stage
      && active.some((candidate) => (
        candidate.workspaceId === session.workspaceId
        && candidate.tileId === session.tileId
        && candidate.status !== 'exited'
      ))
    ))
    if (running || opening.has(key)) {
      throw new WorkError(task ? 'This task already has a running session' : 'This work already has a design session')
    }

    opening.add(key)
    try {
      return await launch(input, work, task, stage)
    } finally {
      opening.delete(key)
    }
  }
}
