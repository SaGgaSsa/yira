/** How the application started by an agent receives the variables file. */
export type EnvironmentVariablesMode = 'compose' | 'session'

/**
 * A place to query and try the application against, such as the local copy of one client. Its DBX connection is
 * the one with the same name; to start the application it can have a variables file. Saved on this computer only.
 */
export interface Environment {
  id: string
  name: string
  /** Workspaces where it can be chosen. */
  workspaceIds: string[]
  /** Absolute path; empty when the environment is only for queries. */
  variablesFile: string
  /** `compose`: Docker Compose reads the file. `session`: the agent session starts with its variables. */
  variablesMode: EnvironmentVariablesMode
}

export interface DbxConnection {
  id: string
  name: string
  type: string
}

/** DBX limits an agent session to the connections in this variable. */
export const DBX_SCOPE_VARIABLE = 'DBX_MCP_SCOPE_CONNECTION_IDS'

/** What Docker Compose receives with the `compose` mode. */
export const COMPOSE_VARIABLES = { file: 'COMPOSE_ENV_FILES', project: 'COMPOSE_PROJECT_NAME' } as const

/** DBX names can repeat, and then there is no telling which one is meant. */
export type DbxConnectionMatch =
  | { status: 'ok'; connection: DbxConnection }
  | { status: 'missing' }
  | { status: 'repeated' }

export type DbxConnectionsResult =
  | { status: 'ok'; connections: DbxConnection[] }
  /** DBX is not set up in any agent of this computer. */
  | { status: 'not-found' }
  | { status: 'error'; message: string }

export interface EnvironmentVariable {
  name: string
  value: string
}

export type EnvironmentVariablesResult =
  | { status: 'ok'; variables: EnvironmentVariable[] }
  | { status: 'missing' }
  | { status: 'error' }

export interface EnvironmentsApi {
  listConnections: () => Promise<DbxConnectionsResult>
  /** Of the given variables files, the ones that are not there. */
  missingFiles: (paths: string[]) => Promise<string[]>
  /** The variables in a file, to show what a session receives. */
  readVariables: (path: string) => Promise<EnvironmentVariablesResult>
  /** Asks for a variables file; null when the user cancels. */
  chooseFile: () => Promise<string | null>
}

export const ENVIRONMENT_LIMITS = {
  environments: 50,
  name: 120,
  path: 1_024,
  workspaces: 200,
  /** Environments one session can query. */
  perSession: 10,
} as const

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/
/** Ids travel in launch arguments and, for DBX connections, in a comma separated list. */
const ID = /^[A-Za-z0-9._:-]{1,128}$/

export function isEnvironmentId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value)
}

function singleLine(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return text.length <= maxLength && !CONTROL_CHARACTERS.test(text) ? text : ''
}

function absolutePath(value: unknown): string {
  const path = singleLine(value, ENVIRONMENT_LIMITS.path)
  return /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(path) ? path : ''
}

/** Keeps the entries that can be used; two with the same id or name leave only the first. */
export function normalizeEnvironments(value: unknown): Environment[] {
  if (!Array.isArray(value)) return []
  const environments: Environment[] = []
  for (const entry of value as unknown[]) {
    if (entry === null || typeof entry !== 'object') continue
    const raw = entry as Partial<Record<keyof Environment, unknown>>
    const name = singleLine(raw.name, ENVIRONMENT_LIMITS.name)
    if (!name || !isEnvironmentId(raw.id)) continue
    if (environments.some((other) => other.id === raw.id || sameEnvironmentName(other.name, name))) continue
    const workspaceIds = Array.isArray(raw.workspaceIds) ? raw.workspaceIds : []
    environments.push({
      id: raw.id,
      name,
      workspaceIds: [...new Set(workspaceIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
        .slice(0, ENVIRONMENT_LIMITS.workspaces),
      variablesFile: absolutePath(raw.variablesFile),
      variablesMode: raw.variablesMode === 'session' ? 'session' : 'compose',
    })
    if (environments.length === ENVIRONMENT_LIMITS.environments) break
  }
  return environments
}

export function sameEnvironmentName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

/** The connection an environment uses: the one with its name. */
export function findEnvironmentConnection(name: string, connections: readonly DbxConnection[]): DbxConnectionMatch {
  const exact = connections.filter((connection) => connection.name.trim() === name.trim())
  const matches = exact.length > 0
    ? exact
    : connections.filter((connection) => sameEnvironmentName(connection.name, name))
  if (matches.length === 0) return { status: 'missing' }
  return matches.length === 1 ? { status: 'ok', connection: matches[0] } : { status: 'repeated' }
}

/** Null when it is not a list of distinct environment ids. */
export function normalizeEnvironmentIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > ENVIRONMENT_LIMITS.perSession) return null
  if (!value.every(isEnvironmentId) || new Set(value).size !== value.length) return null
  return [...value]
}

/** The ones that can be chosen in any of these workspaces, in the order of the settings. */
export function environmentsForWorkspaces(
  environments: readonly Environment[],
  workspaceIds: readonly string[],
): Environment[] {
  return environments.filter((environment) => environment.workspaceIds.some((id) => workspaceIds.includes(id)))
}

/** Docker Compose only accepts lowercase letters, digits, dashes and underscores, and a letter or digit first. */
export function composeProjectName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '') || 'environment'
}
