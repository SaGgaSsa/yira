import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { createZstdDecompress } from 'node:zlib'

import {
  AGENT_PROVIDER_COMMANDS,
  AGENT_PROVIDERS,
  type AgentProvider,
  type AgentProviderAvailabilitySnapshot,
  type AgentProviderConfig,
} from '@shared/types'
import { normalizeAgentProviderConfig } from '@shared/workspaceConfig'

export const MAX_RESUME_ID_LENGTH = 256

export interface AgentCommand {
  provider: AgentProvider
  command: string
  args: string[]
}

export interface AgentCommandOptions {
  /** Start a new conversation under `resumeId` instead of resuming it. */
  newSession?: boolean
}

export interface InstalledCommandOptions {
  env?: NodeJS.ProcessEnv
  /** Defaults to the platform Yira runs on. */
  platform?: NodeJS.Platform
}

export interface AgentProviderAdapter {
  readonly provider: AgentProvider
  readonly command: string
  buildCommand(config: unknown, resumeId?: unknown, options?: AgentCommandOptions): AgentCommand
  transcriptRoot(homeDirectory?: string): string
  isAvailable(options?: InstalledCommandOptions): Promise<boolean>
}

/**
 * Session identifiers are values, never paths or shell snippets. The same
 * validation is used by launch and history-resume callers.
 */
export function normalizeResumeId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  if (!normalized || normalized.length > MAX_RESUME_ID_LENGTH) return null
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(normalized) ? normalized : null
}

export function getAgentHomeDirectory(provider: AgentProvider, homeDirectory = homedir()): string {
  return provider === 'claude'
    ? process.env.CLAUDE_CONFIG_DIR || join(homeDirectory, '.claude')
    : process.env.CODEX_HOME || join(homeDirectory, '.codex')
}

function providerRoot(provider: AgentProvider, homeDirectory: string): string {
  return join(getAgentHomeDirectory(provider, homeDirectory), provider === 'claude' ? 'projects' : 'sessions')
}

function pathEntries(command: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const pathValue = env.PATH ?? env.Path ?? ''
  if (!pathValue) return []

  const entries = pathValue.split(delimiter).filter(Boolean)
  if (platform !== 'win32') return entries.map((entry) => join(entry, command))

  const extensions = (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
  const candidates = [command, ...extensions.map((extension) => `${command}${extension.toLowerCase()}`)]
  return entries.flatMap((entry) => candidates.map((candidate) => join(entry, candidate)))
}

/**
 * Locate an executable by inspecting PATH. This deliberately never invokes
 * the provider (or a shell); availability is a filesystem fact only.
 */
export async function detectInstalledCommand(
  command: string,
  options: InstalledCommandOptions = {},
): Promise<boolean> {
  if (!/^[A-Za-z0-9._-]+$/.test(command)) return false
  const platform = options.platform ?? process.platform
  const accessMode = platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK
  for (const candidate of pathEntries(command, options.env ?? process.env, platform)) {
    try {
      await fs.access(candidate, accessMode)
      const stats = await fs.stat(candidate)
      if (stats.isFile()) return true
    } catch {
      // Continue through PATH entries. A missing or non-executable candidate
      // is not an error for provider availability.
    }
  }
  return false
}

function buildFixedProviderCommand(
  provider: AgentProvider,
  configValue: unknown,
  resumeValue?: unknown,
  options: AgentCommandOptions = {},
): AgentCommand {
  const config = normalizeAgentProviderConfig(configValue)
  const args = [...config.args]
  const resumeId = resumeValue === undefined ? undefined : normalizeResumeId(resumeValue)
  if (resumeValue !== undefined && !resumeId) throw new Error('Invalid agent resume id')

  // Claude's documented resume option is a flag; Codex uses the `resume`
  // subcommand. Configured args stay data-only and are never shell-joined.
  // Claude can also start a new conversation with a preset ID, which lets a
  // tile resume it later. Codex has no equivalent, so it starts without one.
  if (resumeId && options.newSession) {
    if (provider === 'claude') args.push('--session-id', resumeId)
  } else if (resumeId) {
    if (provider === 'claude') args.push('--resume', resumeId)
    else args.push('resume', resumeId)
  }

  // Codex defaults to the alternate screen, which has no scrollback, so
  // terminal search would only see the visible screen. The flag is accepted
  // after `resume <id>` too.
  if (provider === 'codex' && !args.includes('--no-alt-screen')) args.push('--no-alt-screen')

  return {
    provider,
    command: AGENT_PROVIDER_COMMANDS[provider],
    args,
  }
}

class FixedAgentProviderAdapter implements AgentProviderAdapter {
  readonly command: string

  constructor(readonly provider: AgentProvider) {
    this.command = AGENT_PROVIDER_COMMANDS[provider]
  }

  buildCommand(config: unknown, resumeId?: unknown, options?: AgentCommandOptions): AgentCommand {
    return buildFixedProviderCommand(this.provider, config, resumeId, options)
  }

  transcriptRoot(homeDirectory = homedir()): string {
    return providerRoot(this.provider, homeDirectory)
  }

  isAvailable(options: InstalledCommandOptions = {}): Promise<boolean> {
    return detectInstalledCommand(this.command, options)
  }
}

const ADAPTERS: Readonly<Record<AgentProvider, AgentProviderAdapter>> = {
  claude: new FixedAgentProviderAdapter('claude'),
  codex: new FixedAgentProviderAdapter('codex'),
}

export function getAgentProviderAdapter(provider: AgentProvider): AgentProviderAdapter {
  return ADAPTERS[provider]
}

export function buildAgentCommand(
  provider: AgentProvider,
  config: AgentProviderConfig | unknown,
  resumeId?: unknown,
  options?: AgentCommandOptions,
): AgentCommand {
  return getAgentProviderAdapter(provider).buildCommand(config, resumeId, options)
}

/**
 * True when the provider has a saved conversation for this ID. Claude writes
 * `projects/<project>/<id>.jsonl` only after the first message; Codex IDs only
 * come from its own history, so they are assumed to exist.
 */
export async function agentSessionExists(
  provider: AgentProvider,
  sessionId: string,
  homeDirectory = homedir(),
): Promise<boolean> {
  if (provider !== 'claude') return true
  const id = normalizeResumeId(sessionId)
  if (!id) return false

  const root = providerRoot(provider, homeDirectory)
  let projects: string[]
  try {
    projects = await fs.readdir(root)
  } catch {
    return false
  }
  for (const project of projects) {
    try {
      await fs.access(join(root, project, `${id}.jsonl`))
      return true
    } catch {
      // Not in this project directory.
    }
  }
  return false
}

export interface CodexConversation {
  id: string
  cwd: string
  /** When Codex started the conversation, which is before its first message. */
  createdAt: number
}

const ROLLOUT_NAME = /^rollout-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-.+\.jsonl(\.zst)?$/
const MAX_ROLLOUT_HEADER_CHARS = 2 * 1024 * 1024
const MAX_ROLLOUT_DAYS = 400

/** The first line of a rollout, which can be long and, for an old one, compressed. */
async function readFirstLine(path: string, compressed: boolean): Promise<string> {
  const handle = await fs.open(path, 'r')
  const file = handle.createReadStream()
  const stream = compressed ? file.pipe(createZstdDecompress()) : file
  if (compressed) file.on('error', (error) => stream.destroy(error))
  try {
    let text = ''
    for await (const chunk of stream.setEncoding('utf8')) {
      text += chunk
      const end = text.indexOf('\n')
      if (end >= 0) return text.slice(0, end)
      if (text.length > MAX_ROLLOUT_HEADER_CHARS) break
    }
    throw new Error('Unreadable Codex rollout')
  } finally {
    file.destroy()
  }
}

function parseConversation(line: string): CodexConversation | null {
  const record = JSON.parse(line) as { type?: unknown; payload?: Record<string, unknown> }
  if (record.type !== 'session_meta' || !record.payload) throw new Error('Unreadable Codex rollout')
  const { id, cwd, timestamp, originator, source, thread_source: threadSource } = record.payload
  // Only conversations of the terminal interface: its source is `vscode` when a background server runs it.
  if (originator !== 'codex-tui' && originator !== 'codex_cli_rs') return null
  if (typeof source !== 'string' || source === 'exec' || (threadSource !== undefined && threadSource !== 'user')) {
    return null
  }
  const createdAt = typeof timestamp === 'string' ? Date.parse(timestamp) : Number.NaN
  if (!normalizeResumeId(id) || typeof cwd !== 'string' || Number.isNaN(createdAt)) {
    throw new Error('Unreadable Codex rollout')
  }
  return { id: id as string, cwd, createdAt }
}

/**
 * Conversations started in the terminal since a moment. Codex writes the file of one with its first
 * message. Only the folders of those dates are read, and a file that cannot be read throws: a caller
 * that picks one conversation must not miss another.
 */
export async function listCodexConversations(
  since: number,
  homeDirectory = homedir(),
): Promise<CodexConversation[]> {
  const root = providerRoot('codex', homeDirectory)
  const conversations: CodexConversation[] = []
  const day = new Date(since)
  day.setHours(0, 0, 0, 0)
  for (let index = 0; day.getTime() <= Date.now(); index += 1, day.setDate(day.getDate() + 1)) {
    if (index === MAX_ROLLOUT_DAYS) throw new Error('Too many Codex rollout folders')
    const directory = join(
      root,
      String(day.getFullYear()),
      String(day.getMonth() + 1).padStart(2, '0'),
      String(day.getDate()).padStart(2, '0'),
    )
    let names: string[]
    try {
      names = await fs.readdir(directory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    for (const name of names) {
      const match = ROLLOUT_NAME.exec(name)
      if (!match) continue
      const [, date, hours, minutes, seconds, compressed] = match
      // The name has the local start time without milliseconds.
      if (Date.parse(`${date}T${hours}:${minutes}:${seconds}`) + 1_000 <= since) continue
      const conversation = parseConversation(await readFirstLine(join(directory, name), compressed !== undefined))
      if (conversation && conversation.createdAt >= since) conversations.push(conversation)
    }
  }
  return conversations
}

export async function detectInstalledAgentProviders(
  options: InstalledCommandOptions = {},
): Promise<Record<AgentProvider, boolean>> {
  const entries = await Promise.all(AGENT_PROVIDERS.map(async (provider) => [
    provider,
    await getAgentProviderAdapter(provider).isAvailable(options),
  ] as const))
  return Object.fromEntries(entries) as Record<AgentProvider, boolean>
}

export async function getAgentProviderAvailability(
  configs?: Partial<Record<AgentProvider, unknown>>,
  options: InstalledCommandOptions = {},
): Promise<AgentProviderAvailabilitySnapshot> {
  const installed = await detectInstalledAgentProviders(options)
  return Object.fromEntries(AGENT_PROVIDERS.map((provider) => [provider, {
    provider,
    command: AGENT_PROVIDER_COMMANDS[provider],
    configured: normalizeAgentProviderConfig(configs?.[provider]).enabled,
    available: installed[provider],
  }])) as AgentProviderAvailabilitySnapshot
}

export function getAgentProviderTranscriptRoot(provider: AgentProvider, homeDirectory = homedir()): string {
  return getAgentProviderAdapter(provider).transcriptRoot(homeDirectory)
}
