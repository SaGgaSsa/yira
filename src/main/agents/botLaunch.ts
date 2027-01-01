import type { AgentProvider } from '@shared/types'
import { isBotAvailableInWorkspace, type BotDefinition, type BotToolId } from '@shared/bots'

export interface BotMcpLaunch {
  scriptPath: string
  bridgeFile: string
  token: string
  /** Required for claude: the JSON file passed to --mcp-config. */
  claudeConfigPath?: string
  /** Tool names (without the mcp__yira__ prefix) that run without asking. */
  autoApprovedTools?: string[]
}

/** The DBX server of a session with environments, already limited to their connections. */
export interface DbxMcpLaunch {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
  /** Required for claude: the JSON file passed to --mcp-config, shared with the Yira server. */
  claudeConfigPath?: string
  /** Codex only: pass --no-daemon. */
  noDaemon?: boolean
}

export interface BotLaunchInput {
  provider: AgentProvider
  /** Empty means no flag. */
  model: string
  /** Empty means no flag. */
  role: string
  /** Required for claude when the role is not empty. */
  roleFilePath?: string
  /** Yira MCP server to attach to the session. */
  mcp?: BotMcpLaunch
  dbx?: DbxMcpLaunch
}

const MCP_SERVER_NAME = 'yira'

const AUTO_APPROVED_READ_TOOLS: BotToolId[] = ['sessions_search', 'session_read']

/**
 * Yira tools that run without asking: the bot tools that only read and every
 * session tool. Bot tools that open or start sessions stay out so the CLI asks.
 */
export function autoApprovedYiraTools(botTools: readonly BotToolId[], sessionTools: readonly string[]): string[] {
  return [
    ...AUTO_APPROVED_READ_TOOLS.filter((tool) => botTools.includes(tool)),
    ...(botTools.includes('bots_call') ? ['bots_list'] : []),
    ...sessionTools,
  ]
}

/** Flags for what the session may reach outside its folder and whether it may write. */
export function buildAgentAccessArgs(input: {
  provider: AgentProvider
  addDirectories?: readonly string[]
  /** `edit-tools`: no editing tools for Claude, but Codex keeps its usual sandbox to build and run. */
  readOnly?: boolean | 'edit-tools'
}): string[] {
  const { provider } = input
  const readOnly = input.readOnly === 'edit-tools' && provider === 'codex' ? false : Boolean(input.readOnly)
  // Codex refuses to start with --add-dir in a read-only sandbox, which can read any folder anyway.
  const directories = provider === 'codex' && readOnly ? [] : input.addDirectories ?? []
  const args = directories.flatMap((directory) => ['--add-dir', directory])
  if (!readOnly) return args
  // Variadic flags swallow a following positional prompt, so they use the = form.
  if (provider === 'claude') args.push('--disallowedTools=Edit,Write,NotebookEdit')
  else args.push('--sandbox', 'read-only')
  return args
}

function botMcpServerArgs({ scriptPath, bridgeFile, token }: Pick<BotMcpLaunch, 'scriptPath' | 'bridgeFile' | 'token'>): string[] {
  return [scriptPath, '--bridge-file', bridgeFile, '--token', token]
}

/** Claude MCP config file with the Yira server, the DBX server or both. */
export function buildBotMcpConfigJson(
  yira?: { scriptPath: string; bridgeFile: string; token: string },
  dbx?: Pick<DbxMcpLaunch, 'name' | 'command' | 'args' | 'env'>,
): string {
  return JSON.stringify({
    mcpServers: {
      ...(yira ? { [MCP_SERVER_NAME]: { type: 'stdio', command: 'node', args: botMcpServerArgs(yira) } } : {}),
      ...(dbx ? { [dbx.name]: { type: 'stdio', command: dbx.command, args: dbx.args, env: dbx.env } } : {}),
    },
  }, null, 2)
}

/** One line without double quotes, % or line breaks: PowerShell passes it intact and Codex reads it as a string. */
export function flattenBotRoleForCodex(role: string): string {
  return role
    .replace(/\r\n|\r|\n|\t/g, ' ')
    .replace(/"/g, "'")
    .replace(/%/g, '％')
    .replace(/ {2,}/g, ' ')
    .trim()
}

function buildClaudeBotArgs({ model, role, roleFilePath, mcp, dbx }: BotLaunchInput): string[] {
  const args: string[] = []
  if (model) args.push('--model', model)
  if (role.trim()) {
    if (!roleFilePath) throw new Error('Bot role file path is required for Claude')
    args.push('--append-system-prompt-file', roleFilePath)
  }
  if (mcp || dbx) {
    const configPath = mcp?.claudeConfigPath ?? dbx?.claudeConfigPath
    if (!configPath) throw new Error('MCP config path is required for Claude')
    // Variadic flags swallow a following positional prompt, so they use the = form.
    args.push(`--mcp-config=${configPath}`)
  }
  if (mcp?.autoApprovedTools?.length) {
    const names = mcp.autoApprovedTools.map((name) => `mcp__${MCP_SERVER_NAME}__${name}`)
    args.push(`--allowedTools=${names.join(',')}`)
  }
  return args
}

const TOML_BARE_KEY = /^[A-Za-z0-9_-]+$/

/** Overrides merge with config.toml, so a server Codex already has only gets these values replaced. */
function codexDbxArgs({ name, command, args, env }: DbxMcpLaunch): string[] {
  if (!TOML_BARE_KEY.test(name) || !Object.keys(env).every((key) => TOML_BARE_KEY.test(key))) {
    throw new Error('Codex cannot override the DBX server: its name and variable names must use only letters, digits, dashes or underscores')
  }
  // Values go into TOML literal strings, which cannot hold a single quote or a line break.
  if ([command, ...args, ...Object.values(env)].some((value) => /['\r\n]/.test(value))) {
    throw new Error('DBX server values cannot contain a single quote or a line break')
  }
  const key = `mcp_servers.${name}`
  return [
    '-c', `${key}.command='${command}'`,
    '-c', `${key}.args=[${args.map((value) => `'${value}'`).join(',')}]`,
    ...Object.entries(env).flatMap(([variable, value]) => ['-c', `${key}.env.${variable}='${value}'`]),
  ]
}

function buildCodexBotArgs({ model, role, mcp, dbx }: BotLaunchInput): string[] {
  const args: string[] = []
  if (model) args.push('-m', model)
  const instructions = flattenBotRoleForCodex(role)
  if (instructions) args.push('-c', `developer_instructions=${instructions}`)
  if (mcp) {
    const serverArgs = botMcpServerArgs(mcp)
    // Values go into TOML literal strings, which cannot hold a single quote.
    if (serverArgs.some((value) => value.includes("'"))) {
      throw new Error('Bot MCP paths and token cannot contain a single quote')
    }
    const tomlArray = serverArgs.map((value) => `'${value}'`).join(',')
    args.push(
      '-c', `mcp_servers.${MCP_SERVER_NAME}.command=node`,
      '-c', `mcp_servers.${MCP_SERVER_NAME}.args=[${tomlArray}]`,
    )
  }
  if (dbx) {
    args.push(...codexDbxArgs(dbx))
    if (dbx.noDaemon) args.push('--no-daemon')
  }
  return args
}

export function buildBotLaunchArgs(input: BotLaunchInput): string[] {
  return input.provider === 'claude' ? buildClaudeBotArgs(input) : buildCodexBotArgs(input)
}

/**
 * Bot values for relaunching a saved tile, or null when the bot was deleted or
 * no longer covers the workspace. A resumed conversation keeps its own model,
 * which the user may have changed since the bot started it.
 */
export function resolveTileBot(
  bot: BotDefinition | null,
  tile: { workspaceId: string; provider: AgentProvider; newConversation: boolean },
): Pick<BotDefinition, 'id' | 'role' | 'model' | 'tools'> | null {
  if (!bot || !isBotAvailableInWorkspace(bot, tile.workspaceId)) return null
  const model = tile.newConversation && bot.provider === tile.provider ? bot.model : ''
  return { id: bot.id, role: bot.role, model, tools: bot.tools }
}
