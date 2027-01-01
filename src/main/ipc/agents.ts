import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { BrowserWindow, ipcMain, type WebContents } from 'electron'
import type {
  AgentPromptImageAttachment,
  AgentProviderAvailabilitySnapshot,
  AgentProvider,
  AgentProviderConfig,
  AgentSessionCapabilities,
  AgentSessionCloseResult,
  AgentSessionCreateResult,
  AgentSessionHistoryResult,
  AgentSessionPinResult,
  AgentSessionTranscriptQuery,
  AgentSessionTranscriptResult,
  AgentActiveSession,
  AgentActiveSessionSnapshot,
  AgentUsageSnapshot,
  AgentUsageHistoryRequest,
  AgentUsageHistorySnapshot,
  AgentUsageSource,
  AgentDetectionSnapshot,
  AgentWorktreeOption,
  WorkspaceConfig,
} from '@shared/types'
import { getAgentPromptIssue } from '@shared/agentPrompt'
import { isBotAvailableInWorkspace, isValidBotId, type BotDefinition } from '@shared/bots'
import { isValidWorktreeName } from '@shared/worktreeName'
import { environmentsForWorkspaces, normalizeEnvironmentIds, type Environment } from '@shared/environments'
import type { AgentUsageService } from '../agentUsage'
import type { AgentUsageIndex } from '../agentUsageIndex'
import { hasManagedAgentHooks } from '../agentHookConfiguration'
import {
  agentSessionExists,
  getAgentHomeDirectory,
  getAgentProviderAvailability,
  listCodexConversations,
  normalizeResumeId,
} from '../agents/providers'
import { agentSessionRegistry, type AgentSessionRegistry } from '../agents/registry'
import { readAgentSessionHistory } from '../agents/history'
import { readAgentSessionTranscript } from '../agents/transcript'
import { getOpenCodeDataDirectory } from '../opencodeUsage'
import {
  appendAgentPromptImages,
  getAgentPromptImageDirectory,
  normalizeAgentPromptImages,
  saveAgentPromptImage,
} from '../agents/promptImages'
import {
  createAgentWorkspaceWorktrees,
  listWorkspaceWorktrees,
  normalizeSessionSuffix,
  removeAgentWorktreeIfClean,
  resolveWorkspaceWorktreeRepositories,
  worktreePathsOverlap,
  type AgentWorkspaceWorktree,
  type AgentWorkspaceWorktreeCreateInput,
  type AgentWorktreeRepository,
  type AgentWorktreeCleanupInput,
  type AgentWorktreeRemovalResult,
  type ListWorkspaceWorktreesInput,
  type ResolveWorkspaceWorktreeRepositoriesInput,
} from '../agents/worktree'
import {
  hasWorkspaceLinks,
  linkWorkspaceEntries,
  removeWorkspaceLinks,
} from '../agents/workspaceLinks'
import { resolveAgentCwd } from '../agents/terminal'
import { resolveTileBot } from '../agents/botLaunch'
import {
  isSafeAgentHistoryQueryInput,
  isAgentProvider,
  normalizeAgentHistoryQuery,
  normalizeAgentOpaqueId,
} from '../agents/query'
import { YIRA_HOME } from '../paths'
import { getWorkspaceAgentConfigById, getWorkspaceRootFolderById } from './workspace'
import { getBotById } from './bots'
import type { AgentsViewLaunchSpec } from './terminal'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'

export const AGENT_SESSIONS_CHANGED_CHANNEL = 'agents:sessions:changed'
export const AGENT_USAGE_CHANGED_CHANNEL = 'agents:usage:changed'
const USAGE_SNAPSHOT_MAX_AGE_MS = 30_000

interface AgentSubscription {
  sender: WebContents
  token: string
  unsubscribe: () => void
  onDestroyed: () => void
}
export interface AgentIPCOptions {
  registry?: AgentSessionRegistry
  availability?: () => Promise<AgentProviderAvailabilitySnapshot>
  history?: (options: {
    provider?: 'claude' | 'codex'
    workspaceRoot?: string
    search?: string
    offset?: number
    limit?: number
  }) => Promise<AgentSessionHistoryResult>
  transcript?: (
    query: AgentSessionTranscriptQuery,
    options: { workspaceRoot?: string },
  ) => Promise<AgentSessionTranscriptResult>
  usageService?: Pick<AgentUsageService, 'getSnapshot' | 'isStale' | 'refresh' | 'subscribe'>
  usageIndex?: Pick<AgentUsageIndex, 'getHistory'>
  promptImageDirectory?: string
  enabledProviders?: () => Promise<AgentProvider[]>
  enabledUsageSources?: () => Promise<AgentUsageSource[]>
  workspaces?: () => Promise<Array<{ id: string; rootFolderPath: string }>>
  createSession?: (target: TerminalSessionTarget, spec: AgentsViewLaunchSpec) => Promise<unknown>
  destroySession?: (target: TerminalSessionTarget) => Promise<void>
  moveSessionToTile?: (target: TerminalSessionTarget) => Promise<void>
  workspaceAgentConfig?: (workspaceId: string) => Promise<Pick<WorkspaceConfig, 'rootFolderPath' | 'sourceControlRepositoryPaths' | 'agentProvider' | 'agentProviders'> | null>
  worktrees?: AgentIPCWorktrees
  worktreesDirectory?: () => Promise<string>
  workspaceLinks?: AgentIPCWorkspaceLinks
  getBot?: (id: string) => Promise<BotDefinition | null>
  environments?: () => Environment[] | Promise<Environment[]>
  restartSession?: (target: TerminalSessionTarget, spec: AgentsViewLaunchSpec) => Promise<unknown>
  sessionExists?: (provider: AgentProvider, sessionId: string) => Promise<boolean>
  codexConversations?: typeof listCodexConversations
  /** True when something else, such as a work, decides the environments of the session. */
  hasFixedEnvironments?: (workspaceId: string, tileId: string) => boolean
}

export interface AgentIPCWorkspaceLinks {
  link: typeof linkWorkspaceEntries
  has: typeof hasWorkspaceLinks
  remove: typeof removeWorkspaceLinks
}

export interface AgentIPCWorktrees {
  resolveWorkspaceWorktreeRepositories: (input: ResolveWorkspaceWorktreeRepositoriesInput) => Promise<AgentWorktreeRepository[]>
  listWorkspaceWorktrees: (input: ListWorkspaceWorktreesInput) => Promise<AgentWorktreeOption[]>
  createAgentWorkspaceWorktrees: (input: AgentWorkspaceWorktreeCreateInput) => Promise<AgentWorkspaceWorktree>
  removeAgentWorktreeIfClean: (input: AgentWorktreeCleanupInput) => Promise<AgentWorktreeRemovalResult>
}

interface NormalizedAgentSessionCreateInput {
  workspaceId: string
  prompt?: string
  resumeSessionId?: string
  resumeCwd?: string
  images: AgentPromptImageAttachment[]
  worktree: boolean
  worktreeRepositories?: string[]
  worktreeName?: string
  existingWorktreePath?: string
  provider?: AgentProvider
  botId?: string
  environmentIds?: string[]
}

const WORKSPACE_WORKTREES_FOLDER = '.worktrees'

const defaultWorktrees: AgentIPCWorktrees = {
  resolveWorkspaceWorktreeRepositories,
  listWorkspaceWorktrees,
  createAgentWorkspaceWorktrees,
  removeAgentWorktreeIfClean,
}

const defaultWorkspaceLinks: AgentIPCWorkspaceLinks = {
  link: linkWorkspaceEntries,
  has: hasWorkspaceLinks,
  remove: removeWorkspaceLinks,
}

function worktreesDirectoryProvider(options: AgentIPCOptions): () => Promise<string> {
  return options.worktreesDirectory ?? (async () => '')
}

function isWorkspaceContainer(repositories: AgentWorktreeRepository[]): boolean {
  return !repositories.some(({ relativePath }) => relativePath === '.')
}

function resolveWorktreesBase(
  configured: string,
  rootPath: string,
  repositories: AgentWorktreeRepository[],
): string {
  if (configured) return configured
  return isWorkspaceContainer(repositories)
    ? join(rootPath, WORKSPACE_WORKTREES_FOLDER)
    : join(YIRA_HOME, 'worktrees')
}

function replicaExcludedPaths(rootPath: string, base: string): string[] {
  const relativeBase = relative(rootPath, base)
  const isInsideRoot = relativeBase
    && relativeBase !== '..'
    && !relativeBase.startsWith('..\\')
    && !relativeBase.startsWith('../')
    && !isAbsolute(relativeBase)
  const insidePath = isInsideRoot ? relativeBase.split(/[\\/]/).join('/') : undefined
  return insidePath && insidePath !== WORKSPACE_WORKTREES_FOLDER
    ? [WORKSPACE_WORKTREES_FOLDER, insidePath]
    : [WORKSPACE_WORKTREES_FOLDER]
}

function sessionViewRoot(rootPath: string, tileId: string): string {
  return join(rootPath, WORKSPACE_WORKTREES_FOLDER, '.sessions', normalizeSessionSuffix(tileId))
}

async function removeSessionView(links: AgentIPCWorkspaceLinks, root: string): Promise<void> {
  try {
    if (await links.has(root)) await links.remove(root)
    await removeEmptyWorktreeRoot(root)
  } catch {
    // The session already closed; only its links remain.
  }
}

async function removeCreatedWorktree(
  worktree: AgentWorkspaceWorktree,
  worktrees: AgentIPCWorktrees,
  links: AgentIPCWorkspaceLinks,
): Promise<void> {
  try {
    const removed = await removeWorkspaceWorktrees(worktree, worktrees.removeAgentWorktreeIfClean)
    if (!removed) return
    await links.remove(worktree.root)
    await removeEmptyWorktreeRoot(worktree.root)
  } catch {
    // Preserve the original failure while still attempting safe cleanup.
  }
}

function liveWorktreeRoots(registry: AgentSessionRegistry): string[] {
  return registry.snapshot().sessions
    .filter((session) => (
      session.status !== 'exited'
      && typeof session.worktreeRoot === 'string'
      && session.worktreeRoot.trim().length > 0
    ))
    .map((session) => session.worktreeRoot as string)
}

function sameWorktreePath(left: string, right: string): boolean {
  const normalize = (value: string): string => {
    const resolved = resolve(value)
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved
  }
  return normalize(left) === normalize(right)
}

async function removeWorkspaceWorktrees(
  worktree: { branch: string; worktrees: Array<{ path: string; baseSha: string }> },
  remove: AgentIPCWorktrees['removeAgentWorktreeIfClean'],
): Promise<boolean> {
  for (const entry of [...worktree.worktrees].reverse()) {
    const result = await remove({ path: entry.path, branch: worktree.branch, baseSha: entry.baseSha })
    if (result === 'kept') return false
  }
  return true
}

async function removeEmptyWorktreeRoot(root: string): Promise<void> {
  try {
    await fs.rmdir(root)
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
    if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') throw error
  }
}

const subscriptions = new Map<number, AgentSubscription>()

function removeSubscription(senderId: number, token?: string): boolean {
  const subscription = subscriptions.get(senderId)
  if (!subscription || (token !== undefined && subscription.token !== token)) return false
  subscriptions.delete(senderId)
  try {
    subscription.sender.removeListener('destroyed', subscription.onDestroyed)
  } catch {
    // WebContents can finish tearing down while explicit unsubscribe runs.
  }
  try {
    subscription.unsubscribe()
  } catch {
    // A renderer teardown must not make an IPC lifecycle operation throw.
  }
  return true
}

function sendSnapshot(sender: WebContents, snapshot: AgentActiveSessionSnapshot): void {
  try {
    if (sender.isDestroyed()) return
    sender.send(AGENT_SESSIONS_CHANGED_CHANNEL, snapshot)
  } catch {
    // A renderer may disappear between isDestroyed and send.
  }
}

function broadcastUsageSnapshot(snapshot: AgentUsageSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    try {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send(AGENT_USAGE_CHANGED_CHANNEL, snapshot)
      }
    } catch {
      // A window can close while a refresh is broadcasting.
    }
  }
}

function normalizedWorkspaceId(value: unknown): string | undefined {
  return value === undefined ? undefined : normalizeAgentOpaqueId(value)
}

async function historyForQuery(input: unknown, readHistory: AgentIPCOptions['history']): Promise<AgentSessionHistoryResult> {
  if (!isSafeAgentHistoryQueryInput(input)) return { items: [], hasMore: false }
  const query = normalizeAgentHistoryQuery(input)
  if (!query) return { items: [], hasMore: false }
  let workspaceRoot: string | undefined
  if (query.workspaceId) {
    workspaceRoot = await getWorkspaceRootFolderById(query.workspaceId) ?? ''
  }
  const reader = readHistory ?? readAgentSessionHistory
  return reader({
    provider: query.provider,
    workspaceRoot,
    search: query.search,
    offset: query.offset,
    limit: query.limit,
  })
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  try {
    const prototype = Object.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
  } catch {
    return false
  }
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function normalizeTranscriptQuery(input: unknown): AgentSessionTranscriptQuery | null {
  if (!isPlainRecord(input) || !isAgentProvider(input.provider)) return null
  const identifier = normalizeResumeId(input.identifier)
  if (!identifier) return null

  const workspaceId = input.workspaceId === undefined
    ? undefined
    : normalizeAgentOpaqueId(input.workspaceId)
  if (input.workspaceId !== undefined && !workspaceId) return null
  if (input.before !== undefined && !isNonNegativeInteger(input.before)) return null
  if (input.limit !== undefined && !isNonNegativeInteger(input.limit)) return null

  return {
    provider: input.provider,
    identifier,
    ...(workspaceId ? { workspaceId } : {}),
    ...(input.before !== undefined ? { before: input.before } : {}),
    ...(input.limit !== undefined ? { limit: input.limit } : {}),
  }
}

const emptyTranscriptResult = (): AgentSessionTranscriptResult => ({
  entries: [],
  start: 0,
  total: 0,
  found: false,
})

async function transcriptForQuery(
  input: unknown,
  readTranscript: AgentIPCOptions['transcript'],
): Promise<AgentSessionTranscriptResult> {
  const query = normalizeTranscriptQuery(input)
  if (!query) return emptyTranscriptResult()

  let workspaceRoot: string | undefined
  if (query.workspaceId) workspaceRoot = await getWorkspaceRootFolderById(query.workspaceId) ?? ''

  const reader = readTranscript ?? readAgentSessionTranscript
  return reader(query, { workspaceRoot })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeCreateInput(
  value: unknown,
  promptImageDirectory: string,
): NormalizedAgentSessionCreateInput {
  if (!isRecord(value)) throw new Error('Invalid agent session input')

  const workspaceId = normalizeAgentOpaqueId(value.workspaceId)
  if (!workspaceId) throw new Error('Invalid agent workspace id')

  let resumeSessionId: string | undefined
  if (value.resumeSessionId !== undefined) {
    const normalizedId = normalizeAgentOpaqueId(value.resumeSessionId)
    resumeSessionId = normalizedId && normalizeResumeId(normalizedId) ? normalizedId : undefined
    if (!resumeSessionId) throw new Error('Invalid agent resume id')
  }

  let prompt: string | undefined
  if (value.prompt !== undefined) {
    if (typeof value.prompt !== 'string' || getAgentPromptIssue(value.prompt) !== null) {
      throw new Error('Invalid agent prompt')
    }
    // A blank prompt starts the agent without an initial message.
    if (value.prompt.trim()) prompt = value.prompt
  }

  let resumeCwd: string | undefined
  if (value.resumeCwd !== undefined) {
    if (typeof value.resumeCwd !== 'string') throw new Error('Invalid agent cwd')
    resumeCwd = value.resumeCwd
  }

  if (value.worktree !== undefined && typeof value.worktree !== 'boolean') {
    throw new Error('Invalid agent worktree option')
  }
  const worktree = value.worktree === true

  let worktreeRepositories: string[] | undefined
  if (value.worktreeRepositories !== undefined) {
    if (
      !worktree
      || !Array.isArray(value.worktreeRepositories)
      || value.worktreeRepositories.length === 0
      || value.worktreeRepositories.length > 32
      || value.worktreeRepositories.some((repository) => (
        typeof repository !== 'string' || !repository.trim()
      ))
    ) {
      throw new Error('Invalid agent worktree option')
    }
    worktreeRepositories = [...value.worktreeRepositories]
  }

  let worktreeName: string | undefined
  if (value.worktreeName !== undefined) {
    if (!worktree || !isValidWorktreeName(value.worktreeName)) {
      throw new Error('Invalid agent worktree name')
    }
    worktreeName = value.worktreeName
  }

  let existingWorktreePath: string | undefined
  if (value.existingWorktreePath !== undefined) {
    if (
      typeof value.existingWorktreePath !== 'string'
      || !value.existingWorktreePath.trim()
      || value.existingWorktreePath.length > 4_096
      || worktree
      || resumeSessionId !== undefined
      || resumeCwd !== undefined
    ) {
      throw new Error('Invalid agent worktree option')
    }
    existingWorktreePath = value.existingWorktreePath
  }

  if (value.provider !== undefined && !isAgentProvider(value.provider)) {
    throw new Error('Invalid agent provider')
  }

  let botId: string | undefined
  if (value.botId !== undefined) {
    if (!isValidBotId(value.botId)) throw new Error('Invalid bot id')
    if (resumeSessionId) throw new Error('Bot sessions cannot resume a conversation yet')
    botId = value.botId
  }

  let environmentIds: string[] | undefined
  if (value.environmentIds !== undefined) {
    const ids = normalizeEnvironmentIds(value.environmentIds)
    if (!ids) throw new Error('Invalid agent environments')
    if (ids.length > 0) environmentIds = ids
  }

  const images = resumeSessionId
    ? []
    : normalizeAgentPromptImages(promptImageDirectory, value.images)

  return {
    workspaceId,
    ...(botId !== undefined ? { botId } : {}),
    ...(prompt !== undefined ? { prompt } : {}),
    ...(resumeSessionId ? { resumeSessionId } : {}),
    ...(resumeCwd !== undefined ? { resumeCwd } : {}),
    images,
    worktree,
    ...(worktreeRepositories ? { worktreeRepositories } : {}),
    ...(worktreeName !== undefined ? { worktreeName } : {}),
    ...(existingWorktreePath !== undefined ? { existingWorktreePath } : {}),
    ...(value.provider !== undefined ? { provider: value.provider } : {}),
    ...(environmentIds ? { environmentIds } : {}),
  }
}

async function enabledProviders(options: AgentIPCOptions): Promise<AgentProvider[]> {
  if (options.enabledProviders) return options.enabledProviders()
  const settings = await import('./settings')
  return settings.getEnabledAgentProviders()
}

function effectiveWorkspaceProvider(
  config: Pick<WorkspaceConfig, 'agentProvider' | 'agentProviders'> | null,
  enabled: AgentProvider[],
): AgentProvider | null {
  const provider = config?.agentProvider
  if (!isAgentProvider(provider) || !enabled.includes(provider)) return null
  return config && config.agentProviders?.[provider]?.enabled === true ? provider : null
}

function sessionTitle(prompt: string | undefined, resumeSessionId: string | undefined): string {
  if (resumeSessionId) {
    const shortId = resumeSessionId.replace(/^agent-/, '').slice(0, 8)
    return `Resume ${shortId}`
  }
  return (prompt ?? '').split(/\r\n|\n|\r/, 1)[0].trim().slice(0, 80)
}

async function resolveBot(
  getBot: (id: string) => Promise<BotDefinition | null>,
  botId: string,
  workspaceId: string,
): Promise<BotDefinition> {
  const bot = await getBot(botId)
  if (!bot) throw new Error('Bot not found')
  if (!isBotAvailableInWorkspace(bot, workspaceId)) {
    throw new Error('This bot is not enabled for this workspace')
  }
  return bot
}

async function launchAgentSession(
  options: AgentIPCOptions,
  target: TerminalSessionTarget,
  spec: AgentsViewLaunchSpec,
): Promise<void> {
  if (options.createSession) {
    await options.createSession(target, spec)
    return
  }
  const terminal = await import('./terminal')
  await terminal.createAgentsViewSession(target, spec)
}

async function destroyAgentSession(options: AgentIPCOptions, target: TerminalSessionTarget): Promise<void> {
  if (options.destroySession) {
    await options.destroySession(target)
    return
  }
  const terminal = await import('./terminal')
  await terminal.destroyAgentsViewSession(target)
}

async function moveAgentSessionToTile(options: AgentIPCOptions, target: TerminalSessionTarget): Promise<void> {
  if (options.moveSessionToTile) {
    await options.moveSessionToTile(target)
    return
  }
  const terminal = await import('./terminal')
  await terminal.moveAgentsViewSessionToTile(target)
}

async function requireOfferedEnvironments(
  options: AgentIPCOptions,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return
  const environments = options.environments
    ? await options.environments()
    : (await import('./settings')).getEnvironments()
  const offered = new Set(environmentsForWorkspaces(environments, [workspaceId]).map(({ id }) => id))
  if (ids.some((id) => !offered.has(id))) {
    throw new Error('An environment is not available in this workspace')
  }
}

/** How each running session was launched, to restart it with other environments. */
const launchSpecs = new Map<string, AgentsViewLaunchSpec>()

function launchSpecKey({ workspaceId, tileId }: TerminalSessionTarget): string {
  return `${workspaceId}\u0000${tileId}`
}

export interface AgentSessionLaunchTarget {
  workspaceId: string
  tileId: string
  provider: AgentProvider
  /** Root of the new or existing worktree the session runs in. */
  worktreeRoot?: string
}

/** Extras for main-process callers; the renderer cannot pass them. */
export interface AgentSessionLaunchOptions {
  /** Runs right before the terminal starts, when the session identity is known. */
  beforeLaunch?: (target: AgentSessionLaunchTarget) => void
  /** Runs when beforeLaunch or the launch itself fails. */
  onLaunchFailed?: (target: AgentSessionLaunchTarget) => void
  addDirectories?: string[]
  readOnly?: AgentsViewLaunchSpec['readOnly']
  /** A new worktree copied from a checkout, by default the workspace folder, with its uncommitted files. */
  copyWorktree?: {
    sourceRoot?: string
    /** Branch and folder name; a taken one gets a numeric suffix. */
    name: string
  }
  /** The existing worktree of the input is only preferred: without it the session starts in the workspace folder. */
  optionalWorktree?: boolean
  /** Replaces the environments of the input and does not need the workspace to offer them. */
  environments?: AgentsViewLaunchSpec['environments']
}

export type AgentSessionLauncher = (
  rawInput: unknown,
  launchOptions?: AgentSessionLaunchOptions,
) => Promise<AgentSessionCreateResult>

let agentSessionLauncher: AgentSessionLauncher | null = null

/** The launcher built by `registerAgentsIPC`, shared with main-process callers such as the MCP bridge. */
export function getAgentSessionLauncher(): AgentSessionLauncher | null {
  return agentSessionLauncher
}

/** Builds the validated agent session launcher used by the IPC handler and main-process callers. */
export function createAgentSessionLauncher(options: AgentIPCOptions = {}): AgentSessionLauncher {
  const promptImageDirectory = options.promptImageDirectory
    ?? getAgentPromptImageDirectory(YIRA_HOME)
  const workspaceAgentConfig = options.workspaceAgentConfig ?? getWorkspaceAgentConfigById
  const worktrees = options.worktrees ?? defaultWorktrees
  const worktreesDirectory = worktreesDirectoryProvider(options)
  const links = options.workspaceLinks ?? defaultWorkspaceLinks
  const registry = options.registry ?? agentSessionRegistry
  const getBot = options.getBot ?? getBotById

  return async (rawInput, launchOptions = {}): Promise<AgentSessionCreateResult> => {
    const input = normalizeCreateInput(rawInput, promptImageDirectory)
    for (const image of input.images) {
      try {
        if (!(await fs.stat(image.path)).isFile()) {
          throw new Error('Agent prompt image is no longer available')
        }
      } catch {
        throw new Error('Agent prompt image is no longer available')
      }
    }

    const config = await workspaceAgentConfig(input.workspaceId)
    const enabled = await enabledProviders(options)
    if (!config) throw new Error('This workspace has no enabled agent')

    let environments: AgentsViewLaunchSpec['environments']
    if (launchOptions.environments) {
      const ids = normalizeEnvironmentIds(launchOptions.environments.ids)
      if (!ids) throw new Error('Invalid agent environments')
      const { requireVariables } = launchOptions.environments
      if (ids.length > 0) environments = { ids, ...(requireVariables ? { requireVariables } : {}) }
    } else if (input.environmentIds) {
      await requireOfferedEnvironments(options, input.workspaceId, input.environmentIds)
      environments = { ids: input.environmentIds }
    }

    const bot = input.botId ? await resolveBot(getBot, input.botId, input.workspaceId) : undefined
    const requestedProvider = bot?.provider ?? input.provider

    let provider: AgentProvider | null
    if (requestedProvider) {
      if (!enabled.includes(requestedProvider)) {
        throw new Error(`Agent provider "${requestedProvider}" is disabled in user settings`)
      }
      if (config.agentProviders[requestedProvider]?.enabled !== true) {
        throw new Error(`Agent provider "${requestedProvider}" is disabled for this workspace`)
      }
      provider = requestedProvider
    } else {
      provider = effectiveWorkspaceProvider(config, enabled)
    }
    if (!provider) throw new Error('This workspace has no enabled agent')

    const providerConfig: AgentProviderConfig = config.agentProviders[provider]

    const workspaceRoot = typeof config.rootFolderPath === 'string' && config.rootFolderPath.trim()
      ? config.rootFolderPath
      : homedir()
    let cwd = resolveAgentCwd(workspaceRoot, input.resumeCwd)
    const tileId = `agent-${randomUUID()}`
    const title = input.images.length > 0 && input.prompt === undefined
      ? 'Image prompt'
      : bot && input.prompt === undefined ? bot.name : sessionTitle(input.prompt, input.resumeSessionId)
    const prompt = appendAgentPromptImages(input.prompt, input.images)
    let worktree: AgentWorkspaceWorktree | undefined
    let createdWorktree: AgentWorkspaceWorktree | undefined
    let sessionView: string | undefined
    let addDirectories: string[] | undefined

    const { copyWorktree } = launchOptions
    if (copyWorktree && (input.worktree || input.existingWorktreePath || input.resumeSessionId)) {
      throw new Error('Invalid agent worktree option')
    }
    const needsRepository = 'Testing in an environment needs a Git repository with at least one commit in this workspace'

    if (input.worktree || copyWorktree) {
      if (!config.rootFolderPath) {
        throw new Error(copyWorktree ? needsRepository : 'Agent worktree requires a workspace folder')
      }
      const workspaceRepositories = await worktrees.resolveWorkspaceWorktreeRepositories({
        rootPath: config.rootFolderPath,
        configuredRepositoryPaths: config.sourceControlRepositoryPaths,
      })
      let repositories = workspaceRepositories
      if (input.worktreeRepositories) {
        const requested = new Set(input.worktreeRepositories)
        const available = new Set(repositories.map(({ relativePath }) => relativePath))
        if ([...requested].some((relativePath) => !available.has(relativePath))) {
          throw new Error('Agent worktree repository is not available')
        }
        repositories = repositories.filter(({ relativePath }) => requested.has(relativePath))
      }
      if (repositories.length === 0) {
        throw new Error(copyWorktree ? needsRepository : 'Agent worktrees require a Git repository with at least one commit')
      }
      if (repositories.length > 32) {
        throw new Error('Agent worktrees support up to 32 repositories')
      }
      const base = resolveWorktreesBase(
        await worktreesDirectory(),
        config.rootFolderPath,
        workspaceRepositories,
      )
      createdWorktree = await worktrees.createAgentWorkspaceWorktrees({
        rootPath: config.rootFolderPath,
        repositories,
        sessionId: tileId,
        baseDirectory: base,
        ...(input.worktreeName ? { name: input.worktreeName } : {}),
        ...(copyWorktree ? {
          name: copyWorktree.name,
          uniqueName: true,
          sourceRoot: copyWorktree.sourceRoot ?? config.rootFolderPath,
        } : {}),
      })
      worktree = createdWorktree
      cwd = worktree.root
      if (isWorkspaceContainer(workspaceRepositories)) {
        try {
          await links.link({
            workspaceRoot: config.rootFolderPath,
            targetRoot: worktree.root,
            worktreePaths: repositories.map(({ relativePath }) => relativePath),
            excludedPaths: replicaExcludedPaths(config.rootFolderPath, base),
          })
        } catch (error) {
          await removeCreatedWorktree(createdWorktree, worktrees, links)
          throw error
        }
      }
    } else if (input.existingWorktreePath) {
      if (!config.rootFolderPath) throw new Error('Agent worktree requires a workspace folder')
      const repositories = await worktrees.resolveWorkspaceWorktreeRepositories({
        rootPath: config.rootFolderPath,
        configuredRepositoryPaths: config.sourceControlRepositoryPaths,
      })
      const base = resolveWorktreesBase(
        await worktreesDirectory(),
        config.rootFolderPath,
        repositories,
      )
      const available = await worktrees.listWorkspaceWorktrees({
        rootPath: config.rootFolderPath,
        configuredRepositoryPaths: config.sourceControlRepositoryPaths,
        activeRoots: liveWorktreeRoots(registry),
      })
      const requested = input.existingWorktreePath
      // Git lists real paths, which a stored root that goes through a link does not match as text.
      const real = await fs.realpath(requested).catch(() => requested)
      let option = available.find((candidate) => (
        sameWorktreePath(candidate.path, requested) || sameWorktreePath(candidate.path, real)
      ))
      // A replica with a single module is listed as that module, inside its root.
      if (!option && await links.has(requested)) {
        const inside = available.find((candidate) => worktreePathsOverlap(candidate.path, real))
        if (inside) option = { ...inside, path: requested }
      }
      if (!option || option.missing) {
        if (!launchOptions.optionalWorktree) throw new Error('This worktree is no longer available')
      } else {
        cwd = option.path
        worktree = {
          root: option.path,
          branch: option.branch ?? option.head,
          worktrees: [],
        }
      }
      if (option && worktree && isWorkspaceContainer(repositories) && !(await links.has(option.path))) {
        const view = sessionViewRoot(config.rootFolderPath, tileId)
        try {
          await links.link({
            workspaceRoot: config.rootFolderPath,
            targetRoot: view,
            linkedWorktrees: option.repositories.map(({ relativePath, path }) => ({ relativePath, path })),
            excludedPaths: replicaExcludedPaths(config.rootFolderPath, base),
          })
        } catch (error) {
          await removeSessionView(links, view)
          throw error
        }
        cwd = view
        addDirectories = option.repositories.map(({ path }) => path)
        sessionView = view
      }
    }

    const target = { workspaceId: input.workspaceId, tileId }
    const launchTarget = { ...target, provider, ...(worktree ? { worktreeRoot: worktree.root } : {}) }
    const directories = [...(addDirectories ?? []), ...(launchOptions.addDirectories ?? [])]
    const spec: AgentsViewLaunchSpec = {
      provider,
      providerConfig,
      ...(!input.resumeSessionId && prompt !== undefined ? { prompt } : {}),
      ...(input.resumeSessionId ? { resumeSessionId: input.resumeSessionId } : {}),
      cwd,
      ...(directories.length > 0 ? { addDirectories: directories } : {}),
      ...(launchOptions.readOnly ? { readOnly: launchOptions.readOnly } : {}),
      title,
      ...(worktree ? {} : { relativeCwd: input.resumeCwd ?? '.' }),
      ...(worktree ? {
        worktree: {
          root: worktree.root,
          branch: worktree.branch,
          worktrees: worktree.worktrees.map(({ path, baseSha }) => ({ path, baseSha })),
        },
      } : {}),
      ...(bot ? { bot: { id: bot.id, role: bot.role, model: bot.model, tools: bot.tools } } : {}),
      ...(environments ? { environments } : {}),
    }

    try {
      launchOptions.beforeLaunch?.(launchTarget)
      await launchAgentSession(options, target, spec)
    } catch (error) {
      if (createdWorktree) await removeCreatedWorktree(createdWorktree, worktrees, links)
      if (sessionView) await removeSessionView(links, sessionView)
      try {
        launchOptions.onLaunchFailed?.(launchTarget)
      } catch {
        // The launch failure is the error to report.
      }
      throw error
    }

    launchSpecs.set(launchSpecKey(target), spec)
    return { workspaceId: input.workspaceId, tileId, provider }
  }
}

export type AgentSessionCloser = (rawInput: unknown) => Promise<AgentSessionCloseResult>

let agentSessionCloser: AgentSessionCloser | null = null

/** The closer built by `registerAgentsIPC`, shared with main-process callers such as the routine scheduler. */
export function getAgentSessionCloser(): AgentSessionCloser | null {
  return agentSessionCloser
}

/** Builds the validated closer for Agents View sessions, including worktree cleanup. */
export function createAgentSessionCloser(options: AgentIPCOptions = {}): AgentSessionCloser {
  const registry = options.registry ?? agentSessionRegistry
  const worktrees = options.worktrees ?? defaultWorktrees
  const links = options.workspaceLinks ?? defaultWorkspaceLinks
  const workspaceAgentConfig = options.workspaceAgentConfig ?? getWorkspaceAgentConfigById

  return async (rawInput: unknown): Promise<AgentSessionCloseResult> => {
    if (!isRecord(rawInput)) throw new Error('Invalid agent session input')
    const workspaceId = normalizeAgentOpaqueId(rawInput.workspaceId)
    const tileId = normalizeAgentOpaqueId(rawInput.tileId)
    if (!workspaceId || !tileId) throw new Error('Invalid agent session id')

    const session = registry.get(workspaceId, tileId)
    if (!session) throw new Error('Agent session not found')
    if (session.surface !== 'agents-view') throw new Error('Only Agents View sessions can be closed here')

    const target = { workspaceId, tileId }
    await destroyAgentSession(options, target)
    registry.remove(workspaceId, tileId)
    launchSpecs.delete(launchSpecKey(target))

    try {
      const config = await workspaceAgentConfig(workspaceId)
      const rootFolderPath = config?.rootFolderPath
      if (typeof rootFolderPath === 'string' && rootFolderPath.trim()) {
        await removeSessionView(links, sessionViewRoot(rootFolderPath, tileId))
      }
    } catch {
      // A closed session must not fail because its replica view cannot be located or removed.
    }

    let worktreeResult: AgentSessionCloseResult['worktree'] = 'none'
    let worktreeRoot: string | undefined
    if (session.worktreeRoot && session.worktreeBranch && session.worktrees?.length) {
      worktreeRoot = session.worktreeRoot
      const shared = registry.snapshot().sessions.some((candidate) => (
        candidate.status !== 'exited'
        && typeof candidate.worktreeRoot === 'string'
        && worktreePathsOverlap(candidate.worktreeRoot, session.worktreeRoot as string)
      ))
      if (shared) {
        // Another live agent still runs under this folder; deleting it would remove its files.
        return { worktree: 'kept', worktreeRoot, worktreeKeptReason: 'shared' }
      }
      try {
        const allRemoved = await removeWorkspaceWorktrees({
          branch: session.worktreeBranch,
          worktrees: session.worktrees,
        }, worktrees.removeAgentWorktreeIfClean)
        if (allRemoved) {
          await links.remove(session.worktreeRoot)
          await removeEmptyWorktreeRoot(session.worktreeRoot)
          worktreeResult = 'removed'
          worktreeRoot = undefined
        } else {
          worktreeResult = 'kept'
        }
      } catch {
        // The session is already closed. A worktree Git refuses to remove
        // (for example, files still locked on Windows) stays in place.
        worktreeResult = 'kept'
      }
    }
    return { worktree: worktreeResult, ...(worktreeResult === 'kept' && worktreeRoot ? { worktreeRoot } : {}) }
  }
}

/** The launch of a session started before the app restarted, as far as the registry knows it. */
async function rebuildLaunchSpec(
  options: AgentIPCOptions,
  session: AgentActiveSession,
): Promise<AgentsViewLaunchSpec> {
  const workspaceAgentConfig = options.workspaceAgentConfig ?? getWorkspaceAgentConfigById
  const links = options.workspaceLinks ?? defaultWorkspaceLinks
  const config = await workspaceAgentConfig(session.workspaceId)
  if (!config) throw new Error('This workspace has no enabled agent')
  const { provider, tileId, worktreeRoot } = session
  const rootFolderPath = config.rootFolderPath?.trim() ? config.rootFolderPath : undefined

  let cwd = worktreeRoot ?? resolveAgentCwd(rootFolderPath ?? homedir(), session.cwd)
  let addDirectories: string[] | undefined
  if (worktreeRoot && rootFolderPath) {
    const view = sessionViewRoot(rootFolderPath, tileId)
    if (await links.has(view)) {
      cwd = view
      addDirectories = [worktreeRoot]
    }
  }

  let bot: AgentsViewLaunchSpec['bot']
  if (session.botId) {
    const definition = await (options.getBot ?? getBotById)(session.botId)
    bot = resolveTileBot(definition, { workspaceId: session.workspaceId, provider, newConversation: true }) ?? undefined
  }

  return {
    provider,
    providerConfig: config.agentProviders[provider],
    cwd,
    ...(addDirectories ? { addDirectories } : {}),
    ...(session.title !== undefined ? { title: session.title } : {}),
    ...(worktreeRoot ? {
      worktree: { root: worktreeRoot, branch: session.worktreeBranch ?? '', worktrees: session.worktrees ?? [] },
    } : { relativeCwd: session.cwd ?? '.' }),
    ...(bot ? { bot } : {}),
  }
}

const UNKNOWN_CONVERSATION = 'Yira does not know the conversation of this session yet. Open a new one.'

async function folderIdentity(path: string): Promise<string> {
  const real = await fs.realpath(path).catch(() => resolve(path))
  return process.platform === 'win32' ? real.toLowerCase() : real
}

/** Launched by this app run without a conversation or a prompt, and not seen working since. */
function hasNotWorked(registry: AgentSessionRegistry, session: AgentActiveSession): boolean {
  const launched = launchSpecs.get(launchSpecKey(session))
  return launched !== undefined && launched.prompt === undefined && launched.resumeSessionId === undefined
    && registry.turnState(session.workspaceId, session.tileId) !== 'worked'
}

/**
 * The conversation of a Codex session Yira started without knowing its id, told apart by folder and start
 * time. Null when it surely has none yet; throws when that is not certain or several could be it.
 */
async function findCodexConversation(
  options: AgentIPCOptions,
  registry: AgentSessionRegistry,
  session: AgentActiveSession,
  cwd: string,
): Promise<string | null> {
  let conversations: Awaited<ReturnType<typeof listCodexConversations>>
  try {
    const since = Date.parse(session.startedAt)
    conversations = await (options.codexConversations ?? listCodexConversations)(since)
  } catch {
    throw new Error(UNKNOWN_CONVERSATION)
  }

  const folder = await folderIdentity(cwd)
  const others = registry.snapshot().sessions.filter((other) => (
    other.status !== 'exited' && !(other.workspaceId === session.workspaceId && other.tileId === session.tileId)
  ))
  const owned = new Set(others.map((other) => other.sessionId))
  const inFolder: typeof conversations = []
  for (const conversation of conversations) {
    if (!owned.has(conversation.id) && await folderIdentity(conversation.cwd) === folder) inFolder.push(conversation)
  }

  if (hasNotWorked(registry, session)) {
    // Codex writes the file with the first message. Either it reports its state and none was sent, or
    // there is no file that could be its conversation.
    if (registry.turnState(session.workspaceId, session.tileId) === 'idle' || inFolder.length === 0) return null
    throw new Error(UNKNOWN_CONVERSATION)
  }
  if (inFolder.length !== 1) throw new Error(UNKNOWN_CONVERSATION)

  // Another session with an unknown conversation in the same folder could be the one that started it.
  for (const other of others) {
    if (other.provider !== 'codex' || other.sessionId !== other.tileId || hasNotWorked(registry, other)) continue
    if (Date.parse(other.startedAt) > inFolder[0].createdAt) continue
    const otherCwd = launchSpecs.get(launchSpecKey(other))?.cwd
      ?? await rebuildLaunchSpec(options, other).then((spec) => spec.cwd, () => undefined)
    if (otherCwd === undefined || await folderIdentity(otherCwd) === folder) throw new Error(UNKNOWN_CONVERSATION)
  }
  return inFolder[0].id
}

/** Restarts the agent of a session with other environments, keeping its conversation. */
function createAgentSessionEnvironmentsSetter(options: AgentIPCOptions): (rawInput: unknown) => Promise<void> {
  const registry = options.registry ?? agentSessionRegistry
  const sessionExists = options.sessionExists ?? agentSessionExists

  return async (rawInput) => {
    if (!isRecord(rawInput)) throw new Error('Invalid agent session input')
    const workspaceId = normalizeAgentOpaqueId(rawInput.workspaceId)
    const tileId = normalizeAgentOpaqueId(rawInput.tileId)
    if (!workspaceId || !tileId) throw new Error('Invalid agent session id')
    const ids = normalizeEnvironmentIds(rawInput.environmentIds)
    if (!ids) throw new Error('Invalid agent environments')

    const session = registry.get(workspaceId, tileId)
    if (!session) throw new Error('Agent session not found')
    if (session.surface !== 'agents-view') throw new Error('Only Agents View sessions can change environments')
    if (session.status === 'exited') throw new Error('Agent session is no longer running')
    if (options.hasFixedEnvironments?.(workspaceId, tileId)) {
      throw new Error('The environments of this session come from its work.')
    }
    await requireOfferedEnvironments(options, workspaceId, ids)

    const target = { workspaceId, tileId }
    const key = launchSpecKey(target)
    const launched = launchSpecs.get(key) ?? await rebuildLaunchSpec(options, session)
    const { prompt: _prompt, resumeSessionId: _resume, environments: _previous, ...base } = launched
    const spec: AgentsViewLaunchSpec = { ...base, ...(ids.length > 0 ? { environments: { ids } } : {}) }
    // A session id equal to the tile id is synthetic: Codex picks its own.
    const conversation = session.provider === 'codex' && session.sessionId === tileId
      ? await findCodexConversation(options, registry, session, launched.cwd)
      : await sessionExists(session.provider, session.sessionId) ? session.sessionId : null
    const relaunch: AgentsViewLaunchSpec = conversation
      ? {
          ...spec,
          resumeSessionId: conversation,
          // A resumed conversation keeps its own model, which the user may have changed.
          ...(spec.bot ? { bot: { ...spec.bot, model: '' } } : {}),
        }
      : spec

    if (options.restartSession) {
      await options.restartSession(target, relaunch)
    } else {
      const terminal = await import('./terminal')
      await terminal.restartAgentsViewSession(target, relaunch)
    }
    launchSpecs.set(key, spec)
  }
}

/** Register all renderer-facing agent operations with validated, data-only inputs. */
export function registerAgentsIPC(options: AgentIPCOptions = {}): void {
  const registry = options.registry ?? agentSessionRegistry
  const promptImageDirectory = options.promptImageDirectory
    ?? getAgentPromptImageDirectory(YIRA_HOME)
  const availability = options.availability ?? (() => getAgentProviderAvailability())
  const usageService = options.usageService
  const usageIndex = options.usageIndex

  ipcMain.handle('agents:promptImages:save', async (_event, input: unknown) =>
    saveAgentPromptImage(promptImageDirectory, input))
  ipcMain.handle('agents:availability', async (): Promise<AgentProviderAvailabilitySnapshot> => availability())
  ipcMain.handle('agents:detect', async (): Promise<AgentDetectionSnapshot> => {
    const home = homedir()
    const result = {} as AgentDetectionSnapshot
    for (const provider of ['claude', 'codex'] as const) {
      const root = getAgentHomeDirectory(provider, home)
      let installed = false
      let hooksInstalled = false
      try { installed = (await fs.stat(root)).isDirectory() } catch { /* absent */ }
      try {
        const hookPath = join(root, provider === 'claude' ? 'settings.json' : 'hooks.json')
        hooksInstalled = hasManagedAgentHooks(await fs.readFile(hookPath, 'utf8'), provider)
      } catch { /* absent or unreadable */ }
      result[provider] = { installed, hooksInstalled }
    }
    let openCodeInstalled = false
    try { openCodeInstalled = (await fs.stat(getOpenCodeDataDirectory(home))).isDirectory() } catch { /* absent */ }
    result.opencode = { installed: openCodeInstalled, hooksInstalled: false }
    return result
  })
  ipcMain.handle('agents:usage:snapshot', async (): Promise<AgentUsageSnapshot | null> => {
    if (!usageService) return null
    if (usageService.isStale(USAGE_SNAPSHOT_MAX_AGE_MS)) await usageService.refresh()
    return usageService.getSnapshot()
  })
  ipcMain.handle('agents:usage:history', async (_event, request: AgentUsageHistoryRequest): Promise<AgentUsageHistorySnapshot | null> => {
    try {
      if (!usageIndex || !request || !['today', '7d', '30d'].includes(request.period)) return null
      const enabled = await (options.enabledUsageSources?.() ?? Promise.resolve(['claude', 'codex'] as AgentUsageSource[]))
      const workspaces = await (options.workspaces?.() ?? Promise.resolve([]))
      return await usageIndex.getHistory(request, enabled, workspaces)
    } catch { return null }
  })
  usageService?.subscribe(broadcastUsageSnapshot)

  const workspaceAgentConfig = options.workspaceAgentConfig ?? getWorkspaceAgentConfigById
  const worktrees = options.worktrees ?? defaultWorktrees
  const worktreesDirectory = worktreesDirectoryProvider(options)
  const createSession = createAgentSessionLauncher(options)
  agentSessionLauncher = createSession

  ipcMain.handle('agents:sessions:capabilities', async (_event, workspaceId: unknown): Promise<AgentSessionCapabilities> => {
    const normalizedWorkspaceId = normalizeAgentOpaqueId(workspaceId)
    if (!normalizedWorkspaceId) throw new Error('Invalid agent workspace id')
    const config = await workspaceAgentConfig(normalizedWorkspaceId)
    const enabled = await enabledProviders(options)
    const provider = effectiveWorkspaceProvider(config, enabled)
    const rootPath = config?.rootFolderPath
    let repositories: AgentWorktreeRepository[] = []
    if (typeof rootPath === 'string' && rootPath.trim().length > 0) {
      try {
        repositories = await worktrees.resolveWorkspaceWorktreeRepositories({
          rootPath,
          configuredRepositoryPaths: config?.sourceControlRepositoryPaths ?? [],
        })
      } catch {
        // An inaccessible workspace cannot offer a worktree capability.
      }
    }
    const providers = config
      ? enabled.filter((candidate) => config.agentProviders?.[candidate]?.enabled === true)
      : []
    const worktreeAvailable = repositories.length > 0
    const configuredDirectory = await worktreesDirectory()
    return {
      provider,
      providers,
      worktreeAvailable,
      worktreeRepositories: repositories.map(({ relativePath, absolutePath }) => ({
        relativePath,
        name: basename(absolutePath),
      })),
      worktreesDirectory: typeof rootPath === 'string' && rootPath.trim()
        ? resolveWorktreesBase(configuredDirectory, rootPath, repositories)
        : join(YIRA_HOME, 'worktrees'),
    }
  })

  ipcMain.handle('agents:worktrees:list', async (_event, workspaceId: unknown): Promise<AgentWorktreeOption[]> => {
    const normalizedWorkspaceId = normalizeAgentOpaqueId(workspaceId)
    if (!normalizedWorkspaceId) throw new Error('Invalid agent workspace id')
    const config = await workspaceAgentConfig(normalizedWorkspaceId)
    const rootPath = config?.rootFolderPath
    if (typeof rootPath !== 'string' || !rootPath.trim()) return []
    try {
      return await worktrees.listWorkspaceWorktrees({
        rootPath,
        configuredRepositoryPaths: config?.sourceControlRepositoryPaths ?? [],
        activeRoots: liveWorktreeRoots(registry),
      })
    } catch {
      // A workspace that moved or became unreadable simply has no worktrees to offer.
      return []
    }
  })

  ipcMain.handle('agents:sessions:create', (_event, rawInput: unknown): Promise<AgentSessionCreateResult> =>
    createSession(rawInput))

  const closeSession = createAgentSessionCloser(options)
  agentSessionCloser = closeSession

  ipcMain.handle('agents:sessions:close', (_event, rawInput: unknown): Promise<AgentSessionCloseResult> =>
    closeSession(rawInput))

  const setSessionEnvironments = createAgentSessionEnvironmentsSetter(options)
  ipcMain.handle('agents:sessions:setEnvironments', (_event, rawInput: unknown): Promise<void> =>
    setSessionEnvironments(rawInput))

  ipcMain.handle('agents:sessions:pin', async (_event, rawInput: unknown): Promise<AgentSessionPinResult> => {
    if (!isRecord(rawInput)) throw new Error('Invalid agent session input')
    const workspaceId = normalizeAgentOpaqueId(rawInput.workspaceId)
    const tileId = normalizeAgentOpaqueId(rawInput.tileId)
    if (!workspaceId || !tileId) throw new Error('Invalid agent session id')

    const session = registry.get(workspaceId, tileId)
    if (!session) throw new Error('Agent session not found')
    if (session.surface !== 'agents-view') throw new Error('Only Agents View sessions can be pinned')
    if (session.status === 'exited') throw new Error('Agent session is no longer running')
    if (session.worktreeRoot) throw new Error('Agent sessions in a worktree cannot be moved to a tile')

    await moveAgentSessionToTile(options, { workspaceId, tileId })
    launchSpecs.delete(launchSpecKey({ workspaceId, tileId }))
    return {
      provider: session.provider,
      // A sessionId equal to the tile id is synthetic (a fresh Codex session)
      // and cannot resume the conversation from a tile.
      ...(session.sessionId !== tileId ? { sessionId: session.sessionId } : {}),
      ...(session.cwd !== undefined ? { cwd: session.cwd } : {}),
      ...(session.botId !== undefined ? { botId: session.botId } : {}),
      ...(session.environmentIds !== undefined ? { environmentIds: session.environmentIds } : {}),
    }
  })

  ipcMain.handle('agents:sessions:snapshot', (_event, workspaceId: unknown): AgentActiveSessionSnapshot => {
    const normalized = normalizedWorkspaceId(workspaceId)
    if (workspaceId !== undefined && !normalized) return { sessions: [] }
    return registry.snapshot(normalized)
  })

  ipcMain.handle('agents:sessions:subscribe', (event, workspaceId: unknown): string | false => {
    const normalized = normalizedWorkspaceId(workspaceId)
    if (workspaceId !== undefined && !normalized) return false
    removeSubscription(event.sender.id)
    const token = randomUUID()
    const unsubscribe = registry.subscribe(
      (snapshot) => sendSnapshot(event.sender, normalized ? {
        sessions: snapshot.sessions.filter((session) => session.workspaceId === normalized),
      } : snapshot),
    )
    const onDestroyed = () => removeSubscription(event.sender.id, token)
    subscriptions.set(event.sender.id, { sender: event.sender, token, unsubscribe, onDestroyed })
    event.sender.once('destroyed', onDestroyed)
    return token
  })

  ipcMain.handle('agents:sessions:unsubscribe', (event, token: unknown): boolean => {
    if (typeof token !== 'string' || !token) return false
    return removeSubscription(event.sender.id, token)
  })

  ipcMain.handle('agents:history', async (_event, input: unknown): Promise<AgentSessionHistoryResult> => {
    try {
      return await historyForQuery(input, options.history)
    } catch {
      // A provider can rotate or partially write local files while the query
      // runs. Renderer receives an empty normalized result, never an error or
      // an untrusted filesystem detail.
      return { items: [], hasMore: false }
    }
  })

  ipcMain.handle('agents:history:transcript', async (_event, input: unknown): Promise<AgentSessionTranscriptResult> => {
    try {
      return await transcriptForQuery(input, options.transcript)
    } catch {
      return emptyTranscriptResult()
    }
  })
}
