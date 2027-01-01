import { exec, execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { composeProjectName, type Environment } from '@shared/environments'
import type { AgentProvider } from '@shared/types'
import { DBX_SCOPE_VARIABLE, findDbxServer, type DbxServer } from './dbxServer'

export interface EnvironmentLaunchRequest {
  ids: string[]
  /** Fail when the variables file is missing instead of starting without its variables. */
  requireVariables?: boolean
}

export interface EnvironmentLaunch {
  ids: string[]
  /** The DBX server to hand to the agent, limited to the chosen connections. */
  dbx: {
    name: string
    command: string
    args: string[]
    env: Record<string, string>
    /** Codex only: keeps the session out of the shared background server. */
    noDaemon?: boolean
  }
  /** Added to the environment of the agent terminal. */
  variables: Record<string, string>
  /** What the agent has to know to query several databases; absent with one. */
  instructions?: string
}

export interface EnvironmentLaunchOptions {
  environments: readonly Environment[]
  findServer?: (provider: AgentProvider) => Promise<DbxServer | null>
  supportsNoDaemon?: () => Promise<boolean>
}

export function resolveEnvironments(ids: readonly string[], environments: readonly Environment[]): Environment[] {
  return ids.map((id) => {
    const environment = environments.find((candidate) => candidate.id === id)
    if (!environment) throw new Error('An environment of this session no longer exists. Choose another one.')
    return environment
  })
}

/** KEY=VALUE lines, optionally exported or quoted. Values are taken as written: nothing is expanded. */
export function parseVariablesFile(text: string): Record<string, string> {
  const variables: Record<string, string> = {}
  const line = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*('[^']*'|"(?:\\[\s\S]|[^"\\])*"|[^\n]*)/gm
  for (const [, key, raw] of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').matchAll(line)) {
    const quoted = raw.length > 1 && (raw[0] === '"' || raw[0] === "'") && raw.endsWith(raw[0])
    if (!quoted) variables[key] = raw.replace(/(^|\s)#.*$/, '').trim()
    else if (raw[0] === "'") variables[key] = raw.slice(1, -1)
    else variables[key] = raw.slice(1, -1).replace(/\\(["\\])/g, '$1')
  }
  return variables
}

async function environmentVariables(
  environment: Environment,
  requireVariables: boolean,
): Promise<Record<string, string>> {
  const path = environment.variablesFile
  const present = await fs.stat(path).then((stats) => stats.isFile(), () => false)
  if (!present) {
    if (requireVariables) throw new Error(`The variables file of ${environment.name} is not there: ${path}`)
    return {}
  }
  if (environment.variablesMode === 'compose') {
    return { COMPOSE_ENV_FILES: path, COMPOSE_PROJECT_NAME: composeProjectName(environment.name) }
  }
  try {
    return parseVariablesFile(await fs.readFile(path, 'utf8'))
  } catch {
    throw new Error(`The variables file of ${environment.name} could not be read: ${path}`)
  }
}

function codexHelp(): Promise<string> {
  return new Promise((resolve, reject) => {
    const done = (error: Error | null, output: string): void => {
      if (error) reject(error)
      else resolve(output)
    }
    const options = { encoding: 'utf8' as const, timeout: 10_000, windowsHide: true }
    // A fixed command line. Windows needs a shell for `codex.cmd`; elsewhere the login shell has the
    // same PATH as the agent terminal.
    if (process.platform === 'win32') exec('codex --help', options, done)
    else execFile(process.env.SHELL || '/bin/sh', ['-l', '-i', '-c', 'codex --help'], options, done)
  })
}

/** Codex versions without `--no-daemon` refuse to start with it. Asked once per app run. */
export function createNoDaemonCheck(help: () => Promise<string> = codexHelp): () => Promise<boolean> {
  let answer: Promise<boolean> | undefined
  return () => {
    answer ??= help().then(
      (output) => output.includes('--no-daemon'),
      () => {
        answer = undefined
        return false
      },
    )
    return answer
  }
}

const codexSupportsNoDaemon = createNoDaemonCheck()

/** DBX 0.4 limits a session to several connections but only finds the first one by name, so it gets every id. */
function queryInstructions(environments: readonly Environment[]): string | undefined {
  if (new Set(environments.map(({ connectionId }) => connectionId)).size < 2) return undefined
  return [
    'This session can query these databases with the DBX tools:',
    ...environments.map(({ name, connectionName, connectionId }) => (
      `- ${name}: connection_id ${connectionId} (DBX connection ${connectionName})`
    )),
    'Always pass connection_id, never connection_name: DBX rejects some of them by name.',
    'Say which database each piece of data comes from.',
  ].join('\n')
}

/** Null without environments. Throws when the session must not start. */
export async function buildEnvironmentLaunch(
  provider: AgentProvider,
  request: EnvironmentLaunchRequest | undefined,
  options: EnvironmentLaunchOptions,
): Promise<EnvironmentLaunch | null> {
  if (!request || request.ids.length === 0) return null
  const chosen = resolveEnvironments(request.ids, options.environments)
  const server = await (options.findServer ?? findDbxServer)(provider)
  if (!server) {
    throw new Error('DBX is not set up on this computer. Add its MCP server to Claude Code or Codex.')
  }
  const scope = { [DBX_SCOPE_VARIABLE]: [...new Set(chosen.map(({ connectionId }) => connectionId))].join(',') }
  // Codex merges these overrides with its own definition, so its other variables, which may be
  // secrets, stay off the command line.
  const codexOwn = provider === 'codex' && server.definedIn === 'codex'
  const variables = chosen.length === 1 && chosen[0].variablesFile
    ? await environmentVariables(chosen[0], request.requireVariables === true)
    : {}
  const instructions = queryInstructions(chosen)
  const noDaemon = provider === 'codex' && await (options.supportsNoDaemon ?? codexSupportsNoDaemon)()

  return {
    ids: [...request.ids],
    dbx: {
      name: server.name,
      command: server.command,
      args: [...server.args],
      env: codexOwn ? scope : { ...server.env, ...scope },
      ...(noDaemon ? { noDaemon: true } : {}),
    },
    variables,
    ...(instructions ? { instructions } : {}),
  }
}
