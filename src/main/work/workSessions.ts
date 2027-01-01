import { stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import type { BotDefinition } from '@shared/bots'
import { composeProjectName, environmentsForWorkspaces, type Environment } from '@shared/environments'
import type { SupportedLanguage } from '@shared/language'
import type { AgentActiveSession, AgentSessionCreateResult } from '@shared/types'
import {
  isCheckOver,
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
  getEnvironments: () => readonly Environment[]
  getBot: (id: string) => Promise<BotDefinition | null>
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

/** The environment goes first: the first line is the session title, which gets cut. */
function sessionPrompt(
  language: SupportedLanguage,
  work: Work,
  task: WorkTask | undefined,
  environment: Environment | undefined,
): string {
  const stage = TASK_STAGE_NAMES[language][task?.stage === 'test' || task?.stage === 'review' ? task.stage : 'implement']
  const title = oneLine(work.title)
  const tried = environment ? ` [${oneLine(environment.name)}]` : ''
  if (language === 'es') {
    const heading = task
      ? `${task.id}${tried}: ${oneLine(task.title)} (trabajo: ${title}; etapa: ${stage})`
      : `Diseño: ${title}`
    return `${heading}\nEmpieza llamando a la herramienta work_context.`
  }
  const heading = task
    ? `${task.id}${tried}: ${oneLine(task.title)} (work: ${title}; stage: ${stage})`
    : `Design: ${title}`
  return `${heading}\nStart by calling the work_context tool.`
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

  /** Worktree of the latest implementation of the task, where its changes are; none if it used the workspace. */
  async function implementationRoot(work: Work, task: WorkTask): Promise<string | undefined> {
    const root = deps.store.snapshot().sessions.filter((session) => (
      session.workId === work.id && session.taskId === task.id && session.stage === 'implement'
    )).at(-1)?.worktreeRoot
    return root !== undefined && await directoryExists(root) ? root : undefined
  }

  async function launch(
    input: WorkSessionOpenInput,
    work: Work,
    task: WorkTask | undefined,
    stage: WorkStage,
    environment: Environment | undefined,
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
    // The images are outside the workspaces: without their folder the agent would ask before reading them.
    const image = work.images?.[0]
    if (image) addDirectories.push(dirname(image.path))

    // A task that is already implemented is checked where its changes are.
    const checked = task && (stage === 'test' || stage === 'review') ? await implementationRoot(work, task) : undefined
    const environmentIds = stage === 'design' || stage === 'implement' ? work.environmentIds ?? [] : []

    const { botId } = input
    // The launcher checks the bot; this is for the name the session keeps.
    const bot = botId === undefined ? undefined : await deps.getBot(botId)
    if (bot === null) throw new WorkError('This bot no longer exists')

    const launcher = deps.getLauncher()
    if (!launcher) throw new WorkError('Yira is still starting; try again')
    return launcher({
      workspaceId,
      prompt: sessionPrompt(deps.getLanguage(), work, task, environment),
      // A bot says the provider.
      ...(bot ? { botId: bot.id } : input.provider ? { provider: input.provider } : {}),
      ...(input.worktree === true && stage === 'implement' ? { worktree: true } : {}),
      ...(checked && !environment ? { existingWorktreePath: checked } : {}),
    }, {
      beforeLaunch: (target) => {
        deps.store.registerSession({
          tileId: target.tileId,
          workspaceId: target.workspaceId,
          provider: target.provider,
          ...(bot ? { botId: bot.id, botName: bot.name } : {}),
          workId: work.id,
          ...(task ? { taskId: task.id } : {}),
          stage,
          ...(environment ? { environmentId: environment.id } : {}),
          ...(target.worktreeRoot ? { worktreeRoot: target.worktreeRoot } : {}),
        })
      },
      onLaunchFailed: (target) => deps.store.removeSession(target.workspaceId, target.tileId),
      ...(addDirectories.length > 0 ? { addDirectories } : {}),
      // A test builds and runs things, which a read-only sandbox does not allow.
      ...(stage === 'implement' ? {} : { readOnly: stage === 'test' ? 'edit-tools' : true }),
      ...(checked && !environment ? { optionalWorktree: true } : {}),
      ...(environmentIds.length > 0 ? { environments: { ids: environmentIds } } : {}),
      // Each trial runs on its own: its copy of the code, its database and its variables file.
      ...(task && environment ? {
        environments: { ids: [environment.id], requireVariables: true },
        copyWorktree: {
          ...(checked ? { sourceRoot: checked } : {}),
          name: `${task.id.toLowerCase()}-${composeProjectName(environment.name)}`,
        },
      } : {}),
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

    const { environmentId } = input
    let environment: Environment | undefined
    if (environmentId !== undefined) {
      if (!task || stage !== 'test') throw new WorkError('Only a task in test can be tried in an environment')
      const environments = deps.getEnvironments()
      if (!environments.some((candidate) => candidate.id === environmentId)) {
        throw new WorkError('This environment no longer exists')
      }
      environment = environmentsForWorkspaces(environments, [task.workspaceId])
        .find((candidate) => candidate.id === environmentId)
      if (!environment) throw new WorkError('This environment is not available in the workspace of this task')
    }

    const key = JSON.stringify([work.id, task?.id, stage, environmentId])
    const active = deps.getActiveSessions()
    const running = snapshot.sessions.some((session) => (
      session.workId === work.id
      && session.taskId === task?.id
      && session.stage === stage
      && session.environmentId === environmentId
      && !(task && isCheckOver(task, session))
      && active.some((candidate) => (
        candidate.workspaceId === session.workspaceId
        && candidate.tileId === session.tileId
        && candidate.status !== 'exited'
      ))
    ))
    if (running || opening.has(key)) {
      if (environment) throw new WorkError(`This task is already being tried in ${environment.name}`)
      throw new WorkError(task ? 'This task already has a running session' : 'This work already has a design session')
    }

    opening.add(key)
    try {
      return await launch(input, work, task, stage, environment)
    } finally {
      opening.delete(key)
    }
  }
}
