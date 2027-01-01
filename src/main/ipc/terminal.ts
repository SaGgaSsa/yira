import { randomUUID } from 'node:crypto'
import { BrowserWindow, ipcMain, type WebContents } from 'electron'
import { promises as fs } from 'fs'
import { dirname, join } from 'path'

import type {
  AgentProvider,
  AgentAlertEvent,
  AgentProviderConfig,
  RemotePreparationResult,
  RemotePreparationStatus,
  RemoteTerminalConfig,
  ShellProfile,
  TerminalAgentMetadata,
  TerminalCreateOptions,
  TerminalCreateResult,
  TerminalExitEvent,
} from '@shared/types'
import type { TerminalSessionIdentity, TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import type { TerminalDaemonSpawn } from '@shared/terminalDaemonProtocol'
import type { TerminalProcessActivitySnapshot } from '@shared/terminalProcessActivity'
import { normalizeAgentProviderConfig } from '@shared/workspaceConfig'
import { getAgentNamedTitle } from '@shared/agentTerminalTitle'
import { detectShellProfiles, detectSshClient } from '../shell-profiles'
import { buildTerminalHistorySetup } from '../terminal-history'
import { resolveTerminalWorkspaceRoot } from '../workspace-root'
import {
  getWorkspacePathById,
  getWorkspaceRemoteTerminalById,
  getWorkspaceRootFolderById,
} from './workspace'
import { buildRemoteSshLaunch } from '../remote-ssh'
import { ensureRemoteSshReady } from '../remote-host-readiness'
import { SemanticAgentAlertState } from '../agentAlerts'
import { getEnabledAgentProviders, getEnvironments, isDbxEnabled } from './settings'
import { normalizeEnvironmentIds } from '@shared/environments'
import {
  buildEnvironmentLaunch,
  type EnvironmentLaunch,
  type EnvironmentLaunchRequest,
} from '../environments/environmentLaunch'
import { clearAllWindowAttention, dismissAgentAlertNotification } from './notifications'
import { agentSessionRegistry } from '../agents/registry'
import { normalizeAgentOpaqueId } from '../agents/query'
import { buildAgentTerminalLaunch, type AgentTerminalLaunch } from '../agents/terminal'
import { agentSessionExists, buildAgentCommand, normalizeResumeId } from '../agents/providers'
import { ensureAgentShellStartupFiles } from '../agents/shellStartup'
import { is } from '@electron-toolkit/utils'
import { writeFileAtomic } from '@shared/atomicWrite'
import type { BotToolId } from '@shared/bots'
import {
  autoApprovedYiraTools,
  buildAgentAccessArgs,
  buildBotLaunchArgs,
  buildBotMcpConfigJson,
  resolveTileBot,
  type BotLaunchInput,
} from '../agents/botLaunch'
import { getActiveBotBridge } from '../bots/botBridge'
import { getBotById, writeBotRoleFile } from './bots'
import {
  buildAgentShellCommand,
  buildWorkspaceScriptShellCommand,
  resolveAgentShellProfile,
  type AgentShellProfileId,
} from '../agents/shellLaunch'
import { connectTerminalDaemon, stopTerminalDaemon } from '../terminalDaemonClient'
import { YIRA_HOME } from '../paths'
import { disposeProcessLister } from '../processTree'
import { TerminalProcessActivityMonitor } from '../terminalProcessActivity'
import {
  PersistentTerminalSessions,
  type PersistentTerminalSubscriber,
  terminalResultFromSnapshot,
} from '../persistentTerminalSessions'
import { terminalDraftTracker } from '../work/terminalDrafts'

function normalizeTerminalId(value: unknown): string | undefined {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return undefined
  const normalized = value.trim()
  return normalized || undefined
}

function normalizeTerminalSessionTarget(
  input: TerminalSessionTarget,
  isAgent: boolean,
): TerminalSessionTarget {
  const tileId = isAgent ? normalizeAgentOpaqueId(input?.tileId) : normalizeTerminalId(input?.tileId)
  const workspaceId = isAgent ? normalizeAgentOpaqueId(input?.workspaceId) : normalizeTerminalId(input?.workspaceId)
  if (!tileId) throw new Error(isAgent ? 'Invalid agent tile id' : 'Invalid terminal tile id')
  if (!workspaceId) throw new Error(isAgent ? 'Invalid agent workspace id' : 'Invalid terminal workspace id')
  return { tileId, workspaceId }
}

function normalizeTerminalSessionIdentity(input: TerminalSessionIdentity): TerminalSessionIdentity {
  const target = normalizeTerminalSessionTarget(input, false)
  if (!Number.isInteger(input?.generation) || input.generation < 1) {
    throw new Error('Invalid terminal session generation')
  }
  return { ...target, generation: input.generation }
}

function daemonSpawnEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
}

function appImagePathForDaemon(): string | undefined {
  if (process.platform !== 'linux') return undefined
  const appImagePath = process.env.APPIMAGE?.trim()
  if (!appImagePath || process.env.APPDIR !== dirname(process.execPath)) return undefined
  return appImagePath
}

let getMainWindow: () => BrowserWindow | null = () => null

const agentAlerts = new SemanticAgentAlertState({
  onChange: (tileId, state) => {
    if (!state) {
      // The episode ended (agent resumed, exited, or its tile closed), so the
      // desktop notification no longer describes anything pending. GNOME also
      // shows the window flash as its own notification until the flash clears.
      dismissAgentAlertNotification(tileId)
      if (agentAlerts.snapshot().size === 0) clearAllWindowAttention()
      return
    }

    const window = getMainWindow()
    if (!window || window.isDestroyed()) return
    const session = agentSessionRegistry.findByTileId(tileId)
    const alertEvent: AgentAlertEvent = {
      tileId,
      workspaceId: session?.workspaceId ?? null,
      provider: state.provider,
      event: state.event,
      priority: state.priority,
      sessionTitle: (getAgentNamedTitle(session?.liveTitle) || session?.title) ?? null,
      surface: session?.surface ?? 'tile',
      ...(state.detail ? { detail: state.detail } : {}),
    }
    window.webContents.send('agents:alert', alertEvent)
    if (BrowserWindow.getAllWindows().some((entry) => !entry.isDestroyed() && entry.isFocused())) return
    window.flashFrame(true)
  },
})

const TERMINAL_DAEMON_DIRECTORY = join(YIRA_HOME, 'terminal-runtime')

const persistentTerminalSessions = new PersistentTerminalSessions({
  connect: () => {
    const options = {
      directory: TERMINAL_DAEMON_DIRECTORY,
      executable: process.execPath,
      entryPath: join(__dirname, 'terminalDaemon.js'),
      appImagePath: appImagePathForDaemon(),
    }
    return connectTerminalDaemon(options)
  },
  registry: agentSessionRegistry,
  onAgentAlert: (identity, alert) => {
    if (alert && getEnabledAgentProviders().includes(alert.provider)) agentAlerts.report(alert)
    else agentAlerts.clearOnFocus(identity.tileId)
  },
  onAgentState: (identity, provider, state) => {
    getTerminalProcessActivityMonitor().setReportedWorking(identity, provider, state === 'working')
  },
  onAgentExit: (identity) => {
    terminalDraftTracker.clear(identity)
    getTerminalProcessActivityMonitor().forgetTerminal(identity)
    agentAlerts.clearOnDestroy(identity.tileId)
    publishWorkspaceScriptSessionExit(identity)
  },
  onAgentDestroyed: (identity) => {
    terminalDraftTracker.clear(identity)
    getTerminalProcessActivityMonitor().forgetTerminal(identity)
    agentAlerts.clearOnDestroy(identity.tileId)
    if (identity.tileId.startsWith('script-')) {
      publishWorkspaceScriptSessionDestroyed({ workspaceId: identity.workspaceId, tileId: identity.tileId })
    }
  },
})

export type WorkspaceScriptSessionEvent =
  | { type: 'exit'; target: TerminalSessionTarget; exitEvent?: TerminalExitEvent }
  | { type: 'destroyed'; target: TerminalSessionTarget }

const workspaceScriptSessionListeners = new Set<(event: WorkspaceScriptSessionEvent) => void>()
const workspaceScriptSessionTargets = new Map<string, TerminalSessionTarget>()

function workspaceScriptSessionKey(target: TerminalSessionTarget): string {
  return JSON.stringify([target.workspaceId, target.tileId])
}

function publishWorkspaceScriptSessionEvent(event: WorkspaceScriptSessionEvent): void {
  for (const listener of [...workspaceScriptSessionListeners]) {
    try { listener(event) } catch { /* Scripts IPC listeners must not affect terminal lifecycle. */ }
  }
}

function publishWorkspaceScriptSessionExit(identity: TerminalSessionIdentity): void {
  if (!identity.tileId.startsWith('script-')) return
  const target = { workspaceId: identity.workspaceId, tileId: identity.tileId }
  workspaceScriptSessionTargets.set(workspaceScriptSessionKey(target), target)
  void persistentTerminalSessions.snapshot(identity).then((snapshot) => {
    publishWorkspaceScriptSessionEvent({
      type: 'exit',
      target,
      ...(snapshot.exitEvent ? { exitEvent: snapshot.exitEvent } : {}),
    })
  }).catch(() => {
    publishWorkspaceScriptSessionEvent({ type: 'exit', target })
  })
}

function publishWorkspaceScriptSessionDestroyed(target: TerminalSessionTarget): void {
  workspaceScriptSessionTargets.delete(workspaceScriptSessionKey(target))
  publishWorkspaceScriptSessionEvent({ type: 'destroyed', target })
}

export interface AgentsViewLaunchSpec {
  provider: AgentProvider
  providerConfig: AgentProviderConfig
  prompt?: string
  resumeSessionId?: string
  cwd: string
  /** Folders outside `cwd` the agent may edit. */
  addDirectories?: string[]
  /** The agent may read but not modify files; see `buildAgentAccessArgs` for `edit-tools`. */
  readOnly?: boolean | 'edit-tools'
  /** Workspace-relative directory; absent when the session runs in a worktree. */
  relativeCwd?: string
  title?: string
  worktree?: {
    root: string
    branch: string
    worktrees: Array<{ path: string; baseSha: string }>
  }
  bot?: { id: string; role: string; model: string; tools: BotToolId[] }
  /** Environments whose databases the session can query. */
  environments?: EnvironmentLaunchRequest
}

let terminalProcessActivityMonitor: TerminalProcessActivityMonitor | null = null

function getTerminalProcessActivityMonitor(): TerminalProcessActivityMonitor {
  if (!terminalProcessActivityMonitor) {
    terminalProcessActivityMonitor = new TerminalProcessActivityMonitor({
      listRoots: () => persistentTerminalSessions.listRunningTerminalProcesses(),
      onChange: (snapshot) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('terminal:processActivity:changed', snapshot)
        }
      },
    })
  }
  return terminalProcessActivityMonitor
}

const remotePreparations = new Map<string, Promise<RemotePreparationResult>>()
const remotePreparationListeners = new Map<string, Set<WebContents>>()
const remotePreparationListenerCleanup = new Map<string, Map<WebContents, () => void>>()
const remotePreparationProgress = new Map<string, { workspaceId: string; status: RemotePreparationStatus }>()
let profiles: ShellProfile[] = []
let sshClient: string | null = null

function toPersistentSubscriber(sender: WebContents): PersistentTerminalSubscriber {
  return sender as unknown as PersistentTerminalSubscriber
}

function resolveProfile(shellProfileId: string): ShellProfile | undefined {
  return profiles.find(profile => profile.id === shellProfileId)
}

function resolveCompatibleAgentShellProfile(): ShellProfile & { id: AgentShellProfileId } {
  const shellProfile = resolveAgentShellProfile(profiles, process.platform, process.env.SHELL)
  if (!shellProfile || (shellProfile.id !== 'powershell' && shellProfile.id !== 'bash'
    && shellProfile.id !== 'zsh' && shellProfile.id !== 'fish')) {
    throw new Error('No compatible shell is available for agent sessions')
  }
  return shellProfile as ShellProfile & { id: AgentShellProfileId }
}

// POSIX agent launches return complete args: bash ignores --rcfile under the profile's --login.
function agentShellArgs(
  shellProfile: ShellProfile,
  launch: ReturnType<typeof buildAgentShellCommand> | null,
): string[] {
  if (launch?.replaceProfileArgs) return [...(launch.shellArgs ?? [])]
  return [...shellProfile.args, ...(launch?.shellArgs ?? [])]
}

function remotePreparationKey(workspaceId: string, remoteTerminal: RemoteTerminalConfig): string {
  return JSON.stringify([
    workspaceId,
    remoteTerminal.host,
    remoteTerminal.port ?? 22,
    remoteTerminal.wakeOnLan?.macAddress ?? '',
    remoteTerminal.wakeOnLan?.broadcastAddress ?? '',
    remoteTerminal.wakeOnLan?.port ?? 9,
  ])
}

function removeRemotePreparationListener(key: string, sender: WebContents): void {
  const listeners = remotePreparationListeners.get(key)
  listeners?.delete(sender)

  const cleanup = remotePreparationListenerCleanup.get(key)?.get(sender)
  if (cleanup) {
    try { sender.removeListener('destroyed', cleanup) } catch { /* ignore */ }
    remotePreparationListenerCleanup.get(key)?.delete(sender)
  }

  if (listeners && listeners.size === 0) remotePreparationListeners.delete(key)
  const cleanupBySender = remotePreparationListenerCleanup.get(key)
  if (cleanupBySender && cleanupBySender.size === 0) remotePreparationListenerCleanup.delete(key)
}

function addRemotePreparationListener(key: string, sender: WebContents): void {
  if (sender.isDestroyed()) return

  const listeners = remotePreparationListeners.get(key) ?? new Set<WebContents>()
  if (listeners.has(sender)) return
  listeners.add(sender)
  remotePreparationListeners.set(key, listeners)

  const onDestroyed = (): void => removeRemotePreparationListener(key, sender)
  const cleanupBySender = remotePreparationListenerCleanup.get(key) ?? new Map<WebContents, () => void>()
  cleanupBySender.set(sender, onDestroyed)
  remotePreparationListenerCleanup.set(key, cleanupBySender)
  try {
    sender.once('destroyed', onDestroyed)
  } catch {
    removeRemotePreparationListener(key, sender)
  }
}

function sendRemotePreparationProgress(
  sender: WebContents,
  payload: { workspaceId: string; status: RemotePreparationStatus },
): boolean {
  try {
    if (sender.isDestroyed()) return false
    sender.send('terminal:preparationProgress', payload)
    return true
  } catch {
    return false
  }
}

function publishRemotePreparationProgress(
  key: string,
  workspaceId: string,
  status: RemotePreparationStatus,
): void {
  const payload = { workspaceId, status }
  remotePreparationProgress.set(key, payload)
  const listeners = remotePreparationListeners.get(key)
  if (!listeners) return

  for (const sender of [...listeners]) {
    if (!sendRemotePreparationProgress(sender, payload)) removeRemotePreparationListener(key, sender)
  }
}

function replayRemotePreparationProgress(key: string, sender: WebContents): void {
  const progress = remotePreparationProgress.get(key)
  if (progress && !sendRemotePreparationProgress(sender, progress)) {
    removeRemotePreparationListener(key, sender)
  }
}

function clearRemotePreparationProgress(key: string): void {
  const cleanupBySender = remotePreparationListenerCleanup.get(key)
  if (cleanupBySender) {
    for (const [sender, cleanup] of cleanupBySender) {
      try { sender.removeListener('destroyed', cleanup) } catch { /* ignore */ }
    }
  }
  remotePreparationListenerCleanup.delete(key)
  remotePreparationListeners.delete(key)
  remotePreparationProgress.delete(key)
}

export function initShellProfiles(): void {
  profiles = detectShellProfiles()
  sshClient = detectSshClient()
}

export function hydrateTerminalSessions(): Promise<void> {
  return persistentTerminalSessions.restore()
}

export function shutdownTerminalSessions(): Promise<void> {
  return persistentTerminalSessions.shutdown()
}

export function countRunningTerminalSessions(): number {
  return persistentTerminalSessions.runningSessionCount()
}

/** Close every terminal and stop the daemon so an installer can replace the app. */
export async function stopTerminalDaemonForUpdate(): Promise<void> {
  stopTerminalProcessActivityMonitor()
  await persistentTerminalSessions.shutdown()
  await stopTerminalDaemon({ directory: TERMINAL_DAEMON_DIRECTORY, timeoutMs: 3_000 })
}

export function stopTerminalProcessActivityMonitor(): void {
  terminalProcessActivityMonitor?.stop()
  disposeProcessLister()
}

export function destroyWorkspaceTerminalSessions(workspaceId: string): Promise<void> {
  return destroyWorkspaceSessions(workspaceId, true)
}

async function getKnownWorkspaceScriptSessionTargets(workspaceId: string): Promise<TerminalSessionTarget[]> {
  const targets = new Map<string, TerminalSessionTarget>()
  for (const target of workspaceScriptSessionTargets.values()) {
    if (target.workspaceId === workspaceId) targets.set(workspaceScriptSessionKey(target), target)
  }

  await persistentTerminalSessions.hydrate()
  for (const processRoot of persistentTerminalSessions.listRunningTerminalProcesses()) {
    if (processRoot.workspaceId !== workspaceId || !processRoot.tileId.startsWith('script-')) continue
    const target = { workspaceId, tileId: processRoot.tileId }
    targets.set(workspaceScriptSessionKey(target), target)
    workspaceScriptSessionTargets.set(workspaceScriptSessionKey(target), target)
  }
  return [...targets.values()]
}

async function destroyWorkspaceSessions(workspaceId: string, permanent: boolean): Promise<void> {
  const scriptTargets = await getKnownWorkspaceScriptSessionTargets(workspaceId)
  if (permanent) await persistentTerminalSessions.destroyWorkspace(workspaceId)
  else await persistentTerminalSessions.closeWorkspace(workspaceId)
  for (const target of scriptTargets) publishWorkspaceScriptSessionDestroyed(target)
}

/** List hydrated, running script PTYs so scripts IPC can recover them after a restart. */
export async function listWorkspaceScriptSessions(workspaceId: string): Promise<TerminalSessionTarget[]> {
  const normalizedWorkspaceId = normalizeAgentOpaqueId(workspaceId)
  if (!normalizedWorkspaceId) throw new Error('Invalid script workspace id')
  await persistentTerminalSessions.hydrate()
  const targets: TerminalSessionTarget[] = []
  for (const processRoot of persistentTerminalSessions.listRunningTerminalProcesses()) {
    if (processRoot.workspaceId !== normalizedWorkspaceId || !processRoot.tileId.startsWith('script-')) continue
    const target = { workspaceId: normalizedWorkspaceId, tileId: processRoot.tileId }
    workspaceScriptSessionTargets.set(workspaceScriptSessionKey(target), target)
    targets.push(target)
  }
  return targets
}

export function subscribeWorkspaceScriptSessionEvents(
  listener: (event: WorkspaceScriptSessionEvent) => void,
): () => void {
  workspaceScriptSessionListeners.add(listener)
  return () => workspaceScriptSessionListeners.delete(listener)
}

export async function createWorkspaceScriptSession(
  target: TerminalSessionTarget,
  spec: { command: string; cwd: string },
): Promise<TerminalCreateResult> {
  const runtimeTarget = normalizeTerminalSessionTarget(target, true)
  if (!runtimeTarget.tileId.startsWith('script-')) throw new Error('Invalid script tile id')
  if (!spec || typeof spec.command !== 'string' || typeof spec.cwd !== 'string' || !spec.cwd.trim()) {
    throw new Error('Invalid workspace script launch')
  }

  const existing = await persistentTerminalSessions.attach(runtimeTarget)
  if (existing?.exitEvent) {
    await persistentTerminalSessions.destroyCurrent(runtimeTarget)
    publishWorkspaceScriptSessionDestroyed(runtimeTarget)
  }

  const snapshot = await persistentTerminalSessions.create(runtimeTarget, () => {
    const shellProfile = resolveCompatibleAgentShellProfile()
    const shellArgs = buildWorkspaceScriptShellCommand({
      shellProfileId: shellProfile.id,
      command: spec.command,
      platform: process.platform,
    })
    const profileArgs = shellProfile.args.filter((arg) => (
      arg.toLowerCase() !== '-noprofile' && arg !== '--login' && arg !== '-l'
    ))
    const environment = daemonSpawnEnvironment()
    if (environment.FORCE_COLOR === undefined) environment.FORCE_COLOR = '1'

    return {
      target: { ...runtimeTarget },
      executable: shellProfile.shell,
      args: [...profileArgs, ...shellArgs],
      cwd: spec.cwd,
      env: environment,
      cols: 120,
      rows: 30,
      local: true,
    }
  })
  workspaceScriptSessionTargets.set(workspaceScriptSessionKey(runtimeTarget), runtimeTarget)
  return terminalResultFromSnapshot(snapshot)
}

export async function destroyWorkspaceScriptSession(target: TerminalSessionTarget): Promise<void> {
  const runtimeTarget = normalizeTerminalSessionTarget(target, true)
  if (!runtimeTarget.tileId.startsWith('script-')) throw new Error('Invalid script tile id')
  await persistentTerminalSessions.destroyCurrent(runtimeTarget)
  publishWorkspaceScriptSessionDestroyed(runtimeTarget)
}

/**
 * Yira MCP server for a bot with granted tools or a session with its own tools;
 * undefined when there are none or the bridge is down.
 */
async function buildYiraMcpLaunch(
  provider: AgentProvider,
  bot: AgentsViewLaunchSpec['bot'],
  target: TerminalSessionTarget,
): Promise<BotLaunchInput['mcp']> {
  const botTools = bot?.tools ?? []
  const bridge = getActiveBotBridge()
  if (!bridge) {
    if (botTools.length > 0) console.warn('[bots] bridge not running; starting without Yira tools')
    return undefined
  }
  const scope = { workspaceId: target.workspaceId, tileId: target.tileId }
  const sessionTools = bridge.sessionToolNames(scope)
  if (botTools.length === 0 && sessionTools.length === 0) return undefined
  const token = bridge.issueToken({ ...scope, ...(bot ? { botId: bot.id } : {}) })
  const scriptPath = is.dev
    ? join(process.cwd(), 'resources', 'yira-bot-mcp.mjs')
    : join(process.resourcesPath, 'yira-bot-mcp.mjs')
  const server = { scriptPath, bridgeFile: bridge.discoveryFilePath, token }
  if (provider !== 'claude') return server
  return { ...server, autoApprovedTools: autoApprovedYiraTools(botTools, sessionTools) }
}

/**
 * Model, role, Yira tools and databases of a session; empty for one without a bot, tools or environments.
 * Claude reads the role from a file; Codex gets it inline, so only Claude needs the file written.
 */
async function buildYiraArgs(
  provider: AgentProvider,
  bot: AgentsViewLaunchSpec['bot'],
  target: TerminalSessionTarget,
  environment?: EnvironmentLaunch | null,
): Promise<string[]> {
  const dbx = environment?.dbx
  let role = bot?.role ?? ''
  let roleFilePath = bot && provider === 'claude' && role.trim() ? await writeBotRoleFile(bot) : undefined
  if (environment?.instructions) {
    role = [role.trim(), environment.instructions].filter(Boolean).join('\n\n')
    if (provider === 'claude') {
      roleFilePath = join(YIRA_HOME, 'bots', 'sessions', `${target.tileId}.instructions.md`)
      await fs.mkdir(dirname(roleFilePath), { recursive: true })
      await writeFileAtomic(roleFilePath, role)
    }
  }
  const mcp = await buildYiraMcpLaunch(provider, bot, target)
  let claudeConfigPath: string | undefined
  if (provider === 'claude' && (mcp || dbx)) {
    claudeConfigPath = join(YIRA_HOME, 'bots', 'sessions', `${target.tileId}.mcp.json`)
    await fs.mkdir(dirname(claudeConfigPath), { recursive: true })
    // Holds the bridge token and the variables of the DBX server.
    await writeFileAtomic(claudeConfigPath, buildBotMcpConfigJson(mcp, dbx), 0o600)
  }
  return buildBotLaunchArgs({
    provider,
    model: bot?.model ?? '',
    role,
    roleFilePath,
    mcp: mcp && { ...mcp, claudeConfigPath },
    dbx: dbx && { ...dbx, claudeConfigPath },
    noDaemon: environment?.noDaemon,
  })
}

function prepareEnvironments(
  provider: AgentProvider,
  request: EnvironmentLaunchRequest | undefined,
): Promise<EnvironmentLaunch | null> {
  return buildEnvironmentLaunch(provider, request, {
    environments: getEnvironments(),
    dbxEnabled: isDbxEnabled(),
  })
}

export async function createAgentsViewSession(
  target: TerminalSessionTarget,
  spec: AgentsViewLaunchSpec,
): Promise<TerminalCreateResult> {
  const { runtimeTarget, build } = prepareAgentsViewLaunch(target, spec)
  return terminalResultFromSnapshot(await persistentTerminalSessions.create(runtimeTarget, build))
}

/** Replace the agent of a running session with a new launch under the same tile. */
export async function restartAgentsViewSession(
  target: TerminalSessionTarget,
  spec: AgentsViewLaunchSpec,
): Promise<TerminalCreateResult> {
  const { runtimeTarget, build } = prepareAgentsViewLaunch(target, spec)
  return terminalResultFromSnapshot(await persistentTerminalSessions.replace(runtimeTarget, build))
}

function prepareAgentsViewLaunch(target: TerminalSessionTarget, spec: AgentsViewLaunchSpec) {
  const runtimeTarget = normalizeTerminalSessionTarget(target, true)
  if (spec.provider !== 'claude' && spec.provider !== 'codex') {
    throw new Error('Invalid agent provider')
  }
  const providerConfig = normalizeAgentProviderConfig(spec.providerConfig)
  if (!providerConfig.enabled) throw new Error(`Agent provider "${spec.provider}" is disabled`)
  const resumeSessionId = spec.resumeSessionId === undefined
    ? undefined
    : normalizeResumeId(spec.resumeSessionId)
  if (spec.resumeSessionId !== undefined && !resumeSessionId) {
    throw new Error('Invalid agent resume id')
  }
  const build = async (): Promise<TerminalDaemonSpawn> => {
    const shellProfile = resolveCompatibleAgentShellProfile()
    const startupDir = process.platform !== 'win32' ? join(YIRA_HOME, 'agent-shell') : undefined
    if (startupDir) await ensureAgentShellStartupFiles(startupDir)

    const providerCommand = buildAgentCommand(spec.provider, providerConfig)
    const args = [...providerCommand.args]
    if (resumeSessionId) {
      args.push(...(spec.provider === 'claude'
        ? ['--resume', resumeSessionId]
        : ['resume', resumeSessionId]))
    }
    // --add-dir accepts several values, so it must precede another flag, not the prompt.
    args.push(...buildAgentAccessArgs({
      provider: spec.provider,
      addDirectories: spec.addDirectories,
      readOnly: spec.readOnly,
    }))
    // A Claude session presets its conversation id so a canvas tile can resume
    // it later, the same mechanism buildFixedProviderCommand uses for tiles.
    const presetSessionId = spec.provider === 'claude' && !resumeSessionId ? randomUUID() : undefined
    if (presetSessionId) args.push('--session-id', presetSessionId)
    const environment = await prepareEnvironments(spec.provider, spec.environments)
    args.push(...await buildYiraArgs(spec.provider, spec.bot, runtimeTarget, environment))

    const launch = buildAgentShellCommand({
      shellProfileId: shellProfile.id,
      command: providerCommand.command,
      args,
      ...(!resumeSessionId && spec.prompt !== undefined ? { prompt: spec.prompt } : {}),
      platform: process.platform,
      exitWithAgent: true,
      ...(startupDir ? { startupDir } : {}),
      ...(process.env.ZDOTDIR !== undefined ? { originalZdotdir: process.env.ZDOTDIR } : {}),
    })
    const startedAt = new Date().toISOString()
    const agent = {
      provider: spec.provider,
      sessionId: resumeSessionId ?? presetSessionId ?? runtimeTarget.tileId,
      startedAt,
      surface: 'agents-view' as const,
      ...(spec.title !== undefined ? { title: spec.title } : {}),
      ...(spec.relativeCwd !== undefined ? { cwd: spec.relativeCwd } : {}),
      ...(spec.worktree ? {
        worktreeRoot: spec.worktree.root,
        worktreeBranch: spec.worktree.branch,
        worktrees: spec.worktree.worktrees.map(({ path, baseSha }) => ({ path, baseSha })),
      } : {}),
      ...(spec.bot ? { botId: spec.bot.id } : {}),
      ...(environment ? { environmentIds: environment.ids } : {}),
      ...(!resumeSessionId && spec.prompt !== undefined ? { startsWithPrompt: true } : {}),
    }

    return {
      target: { ...runtimeTarget },
      executable: shellProfile.shell,
      args: agentShellArgs(shellProfile, launch),
      cwd: spec.cwd,
      env: { ...daemonSpawnEnvironment(), ...environment?.variables, ...launch.env },
      cols: 80,
      rows: 24,
      local: true,
      agent,
      ...(launch.initialCommand !== undefined ? { initialCommand: launch.initialCommand } : {}),
    }
  }
  return { runtimeTarget, build }
}

/** Write Yira's own input to the running session of a tile; it does not count as a user draft. */
export async function writeAgentSessionInput(target: TerminalSessionTarget, data: string): Promise<void> {
  const runtimeTarget = normalizeTerminalSessionTarget(target, true)
  const snapshot = await persistentTerminalSessions.attach(runtimeTarget)
  if (!snapshot || snapshot.exitEvent) throw new Error('Agent session is no longer running')
  await persistentTerminalSessions.write(snapshot.identity, data)
}

export function destroyAgentsViewSession(target: TerminalSessionTarget): Promise<void> {
  return persistentTerminalSessions.destroyCurrent(normalizeTerminalSessionTarget(target, true))
}

export function moveAgentsViewSessionToTile(target: TerminalSessionTarget): Promise<void> {
  return persistentTerminalSessions.setAgentSurface(normalizeTerminalSessionTarget(target, true), 'tile')
}

/** Agent conversations launched or shown running since the app started. */
const launchedAgentSessionIds = new Set<string>()

/**
 * A Claude tile created as a new session keeps its preset ID only to resume
 * after the agent exits. In a later app run it starts a new conversation.
 * Tiles opened from a saved conversation carry its cwd and keep resuming it.
 */
function startsFreshAgentSession(agent: TerminalAgentMetadata): boolean {
  return agent.provider === 'claude'
    && agent.cwd === undefined
    && agent.sessionId !== undefined
    && !launchedAgentSessionIds.has(agent.sessionId)
}

async function buildTerminalDaemonSpawn(
  runtimeTarget: TerminalSessionTarget,
  options: TerminalCreateOptions,
): Promise<TerminalDaemonSpawn> {
  const isAgent = options.agent !== undefined
  const isRemoteSsh = options.connection === 'remote-ssh'
  if (isRemoteSsh && isAgent) throw new Error('Agent terminals cannot use remote SSH')

  const profile = isRemoteSsh ? undefined : resolveProfile(options.shellProfileId)
  if (!isRemoteSsh && !isAgent && !profile) {
    throw new Error(`Shell profile "${options.shellProfileId}" not found or not available`)
  }
  if (isRemoteSsh && !options.remoteTerminal) {
    throw new Error('Remote SSH is not configured for this workspace')
  }
  if (isRemoteSsh && !sshClient) {
    throw new Error('OpenSSH client is not available on this computer')
  }
  const agentShellProfile = isAgent ? resolveCompatibleAgentShellProfile() : undefined

  const spawnEnv = daemonSpawnEnvironment()
  let workspacePath: string | null = null
  let workspaceRootFolderPath: string | null | undefined
  let terminalRoot: ReturnType<typeof resolveTerminalWorkspaceRoot> | null = null
  let historySetup: ReturnType<typeof buildTerminalHistorySetup> = null

  if (!isRemoteSsh) {
    workspacePath = !isAgent ? await getWorkspacePathById(runtimeTarget.workspaceId) : null
    workspaceRootFolderPath = await getWorkspaceRootFolderById(runtimeTarget.workspaceId)
    terminalRoot = profile
      ? resolveTerminalWorkspaceRoot({
        shellProfileId: profile.id,
        workspaceRootFolderPath: workspaceRootFolderPath ?? undefined,
        wslStartInHome: options.wslStartInHome,
      })
      : null
    historySetup = profile && !isAgent ? buildTerminalHistorySetup({
      shellProfileId: profile.id,
      workspaceId: runtimeTarget.workspaceId,
      workspacePath: workspacePath ?? undefined,
      enabled: options.terminalHistoryEnabled,
    }) : null
  } else {
    workspaceRootFolderPath = options.workspaceDir
  }

  if (historySetup) {
    await fs.mkdir(historySetup.historyDir, { recursive: true })
    Object.assign(spawnEnv, historySetup.env)
  }

  let agentLaunch: AgentTerminalLaunch | null = null
  let tileBot: ReturnType<typeof resolveTileBot> = null
  let agentShellCommand: ReturnType<typeof buildAgentShellCommand> | null = null
  let environment: EnvironmentLaunch | null = null
  if (isAgent) {
    const startupDir = process.platform !== 'win32' ? join(YIRA_HOME, 'agent-shell') : undefined
    if (startupDir) await ensureAgentShellStartupFiles(startupDir)
    const requestedAgent = options.agent!
    const savedConversation = requestedAgent.sessionId !== undefined
      && await agentSessionExists(requestedAgent.provider, requestedAgent.sessionId)
    const startFresh = savedConversation && startsFreshAgentSession(requestedAgent)
    const agent = startFresh ? { ...requestedAgent, sessionId: randomUUID() } : requestedAgent
    const newSession = agent.sessionId !== undefined && (startFresh || !savedConversation)
    agentLaunch = buildAgentTerminalLaunch({
      tileId: runtimeTarget.tileId,
      workspaceId: runtimeTarget.workspaceId,
      agent,
      providerConfig: options.agentProviderConfig,
      workspaceRoot: workspaceRootFolderPath ?? options.workspaceDir,
      fallbackCwd: terminalRoot?.cwd ?? process.cwd(),
      newSession,
    })
    if (agent.botId !== undefined) {
      tileBot = resolveTileBot(await getBotById(agent.botId), {
        workspaceId: runtimeTarget.workspaceId,
        provider: agent.provider,
        newConversation: newSession || agent.sessionId === undefined,
      })
      if (!tileBot) console.warn('[bots] the bot of this tile is no longer available; starting without its role and tools')
    }
    const environmentIds = normalizeEnvironmentIds(agent.environmentIds ?? [])
    if (!environmentIds) throw new Error('Invalid agent environments')
    environment = await prepareEnvironments(agentLaunch.provider, { ids: environmentIds })
    if (environment) Object.assign(spawnEnv, environment.variables)
    const yiraArgs = await buildYiraArgs(agentLaunch.provider, tileBot ?? undefined, runtimeTarget, environment)
    launchedAgentSessionIds.add(agentLaunch.sessionId)
    agentShellCommand = buildAgentShellCommand({
      shellProfileId: agentShellProfile!.id,
      command: agentLaunch.command,
      args: [...agentLaunch.args, ...yiraArgs],
      platform: process.platform,
      exitWithAgent: true,
      ...(startupDir ? { startupDir } : {}),
      ...(process.env.ZDOTDIR !== undefined ? { originalZdotdir: process.env.ZDOTDIR } : {}),
    })
  }

  const args = isRemoteSsh
    ? buildRemoteSshLaunch(options.remoteTerminal!, options.remoteStartupCommand).args
    : agentShellProfile
      ? agentShellArgs(agentShellProfile, agentShellCommand)
      : [...profile!.args]
  if (terminalRoot && !agentLaunch) args.push(...terminalRoot.spawnArgs)
  if (historySetup?.shellArgs && !isAgent && !isRemoteSsh) args.push(...historySetup.shellArgs)

  const agent = agentLaunch
    ? {
        provider: agentLaunch.provider,
        sessionId: agentLaunch.sessionId,
        startedAt: new Date().toISOString(),
        ...(tileBot ? { botId: tileBot.id } : {}),
        ...(environment ? { environmentIds: environment.ids } : {}),
      }
    : undefined
  const initialCommand = agentShellCommand?.initialCommand
    ?? (!isRemoteSsh && !isAgent && options.initialCommand?.trim() ? options.initialCommand : undefined)

  return {
    target: { ...runtimeTarget },
    executable: isRemoteSsh ? sshClient! : agentShellProfile ? agentShellProfile.shell : profile!.shell,
    args,
    cwd: agentLaunch?.cwd ?? terminalRoot?.cwd ?? process.cwd(),
    env: agentShellCommand ? { ...spawnEnv, ...agentShellCommand.env } : spawnEnv,
    cols: 80,
    rows: 24,
    local: !isRemoteSsh,
    ...(agent ? { agent } : {}),
    ...(historySetup?.prependCommand ? { prependCommand: historySetup.prependCommand } : {}),
    ...(initialCommand ? { initialCommand } : {}),
  }
}

export function setAgentAlertsEnabled(enabled: boolean): void {
  agentAlerts.setEnabled(enabled)
}

export function registerTerminalIPC(getWindow: () => BrowserWindow | null): void {
  getMainWindow = getWindow
  const processActivityMonitor = getTerminalProcessActivityMonitor()
  ipcMain.handle('terminal:processActivity:snapshot', () => processActivityMonitor.snapshot())
  processActivityMonitor.start()

  ipcMain.handle('shellProfiles:list', async () => profiles)
  ipcMain.handle('terminal:sshAvailable', async () => sshClient !== null)

  ipcMain.handle('terminal:prepareRemote', async (event, workspaceId: string) => {
    const runtimeWorkspaceId = normalizeTerminalId(workspaceId)
    if (!runtimeWorkspaceId) throw new Error('Invalid terminal workspace id')

    const remoteTerminal = await getWorkspaceRemoteTerminalById(runtimeWorkspaceId)
    if (!remoteTerminal) throw new Error('Remote SSH is not configured for this workspace')

    const key = remotePreparationKey(runtimeWorkspaceId, remoteTerminal)
    addRemotePreparationListener(key, event.sender)
    const activePreparation = remotePreparations.get(key)
    if (activePreparation) {
      replayRemotePreparationProgress(key, event.sender)
      return activePreparation
    }

    const preparation = ensureRemoteSshReady(remoteTerminal, {
      onProgress: (status) => publishRemotePreparationProgress(key, runtimeWorkspaceId, status),
    }).finally(() => {
      if (remotePreparations.get(key) === preparation) {
        remotePreparations.delete(key)
        clearRemotePreparationProgress(key)
      }
    })
    remotePreparations.set(key, preparation)
    return preparation
  })

  ipcMain.handle('terminal:create', async (_event, target: TerminalSessionTarget, options: TerminalCreateOptions) => {
    const isAgent = options?.agent !== undefined
    const runtimeTarget = normalizeTerminalSessionTarget(target, isAgent)
    if (options?.agent?.surface === 'agents-view') {
      const existing = await persistentTerminalSessions.attach(runtimeTarget)
      if (!existing || existing.exitEvent || existing.agent?.surface !== 'agents-view') {
        throw new Error('Agent session is no longer running')
      }
      return terminalResultFromSnapshot(existing)
    }
    if (runtimeTarget.tileId.startsWith('script-')) {
      // Script output views only attach; a missing script session must never become a plain shell.
      const existing = await persistentTerminalSessions.attach(runtimeTarget)
      if (!existing) throw new Error('Workspace script session is no longer available')
      return terminalResultFromSnapshot(existing)
    }
    const snapshot = await persistentTerminalSessions.create(
      runtimeTarget,
      () => buildTerminalDaemonSpawn(runtimeTarget, options),
    )
    return terminalResultFromSnapshot(snapshot)
  })

  ipcMain.handle('terminal:attach', async (event, identity: TerminalSessionIdentity) => {
    const runtimeIdentity = normalizeTerminalSessionIdentity(identity)
    const snapshot = await persistentTerminalSessions.rendererAttach(
      runtimeIdentity,
      toPersistentSubscriber(event.sender),
    )
    // Restarting an agent that outlived the app, or that was pinned, continues its conversation.
    if (snapshot.agent && !snapshot.exitEvent) launchedAgentSessionIds.add(snapshot.agent.sessionId)
    return terminalResultFromSnapshot(snapshot)
  })

  ipcMain.handle('terminal:write', async (_, identity: TerminalSessionIdentity, data: string) => {
    const runtimeIdentity = normalizeTerminalSessionIdentity(identity)
    if (typeof data === 'string') terminalDraftTracker.noteInput(runtimeIdentity, data)
    await persistentTerminalSessions.write(runtimeIdentity, data)
  })

  ipcMain.handle('terminal:acknowledgeAgentAlert', async (_, identity: TerminalSessionIdentity) => {
    const normalized = normalizeTerminalSessionIdentity(identity)
    dismissAgentAlertNotification(normalized.tileId)
    await persistentTerminalSessions.acknowledge(normalized)
  })

  ipcMain.handle('terminal:setAgentAlertsEnabled', (_, enabled: boolean) => {
    setAgentAlertsEnabled(enabled === true)
  })

  ipcMain.handle('terminal:resize', async (_, identity: TerminalSessionIdentity, cols: number, rows: number) => {
    await persistentTerminalSessions.resize(normalizeTerminalSessionIdentity(identity), cols, rows)
  })

  ipcMain.handle('terminal:destroy', async (_, identity: TerminalSessionIdentity) => {
    const runtimeIdentity = normalizeTerminalSessionIdentity(identity)
    await persistentTerminalSessions.destroy(runtimeIdentity)
    if (runtimeIdentity.tileId.startsWith('script-')) {
      const target = {
        workspaceId: runtimeIdentity.workspaceId,
        tileId: runtimeIdentity.tileId,
      }
      const remainingSession = await persistentTerminalSessions.attach(target)
      if (!remainingSession) publishWorkspaceScriptSessionDestroyed(target)
    }
  })

  ipcMain.handle('terminal:destroyCurrent', async (_, target: TerminalSessionTarget) => {
    const runtimeTarget = normalizeTerminalSessionTarget(target, false)
    if (runtimeTarget.tileId.startsWith('script-')) {
      await destroyWorkspaceScriptSession(runtimeTarget)
      return
    }
    await persistentTerminalSessions.destroyCurrent(runtimeTarget)
  })

  ipcMain.handle('terminal:closeWorkspace', async (_, workspaceId: string) => {
    if (typeof workspaceId !== 'string' || !workspaceId.trim()) {
      throw new Error('Invalid workspace id')
    }
    await destroyWorkspaceSessions(workspaceId, false)
  })

  ipcMain.handle('terminal:detach', async (event, identity: TerminalSessionIdentity) => {
    await persistentTerminalSessions.rendererDetach(
      normalizeTerminalSessionIdentity(identity),
      toPersistentSubscriber(event.sender),
    )
  })

  ipcMain.on('terminal:ackData', (event, identity: TerminalSessionIdentity, charCount: unknown) => {
    if (typeof charCount !== 'number' || !Number.isFinite(charCount) || charCount <= 0) return
    let runtimeIdentity: TerminalSessionIdentity
    try {
      runtimeIdentity = normalizeTerminalSessionIdentity(identity)
    } catch {
      return
    }
    persistentTerminalSessions.acknowledgeData(runtimeIdentity, toPersistentSubscriber(event.sender), charCount)
  })
}
