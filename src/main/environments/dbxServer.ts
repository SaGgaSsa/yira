import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, promises as fs, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, extname, join } from 'node:path'
import { DBX_SCOPE_VARIABLE, isEnvironmentId, type DbxConnection, type DbxConnectionsResult } from '@shared/environments'
import type { AgentProvider } from '@shared/types'

const DEFAULT_TIMEOUT_MS = 10_000
const MAX_OUTPUT_CHARS = 4 * 1024 * 1024

/** A stdio MCP server as an agent defines it. Its values may hold secrets: never log them. */
export interface DbxServer {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
  /** Agent whose configuration holds this definition; absent for the installed binary. */
  definedIn?: AgentProvider
}

export interface DbxServerPaths {
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
}

type Definition = Omit<DbxServer, 'definedIn'>

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function definitions(servers: unknown): Definition[] {
  if (!isRecord(servers)) return []
  const result: Definition[] = []
  for (const [name, server] of Object.entries(servers)) {
    if (!isRecord(server) || typeof server.command !== 'string' || !server.command) continue
    const args = Array.isArray(server.args) ? server.args.filter((arg): arg is string => typeof arg === 'string') : []
    const env = isRecord(server.env)
      ? Object.fromEntries(Object.entries(server.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : {}
    result.push({ name, command: server.command, args, env })
  }
  return result
}

type TomlTable = { [key: string]: unknown }

function emptyTable(): TomlTable {
  return Object.create(null) as TomlTable
}

function tableAt(root: TomlTable, path: string[]): TomlTable {
  let table = root
  for (const key of path) {
    if (!isRecord(table[key])) table[key] = emptyTable()
    table = table[key] as TomlTable
  }
  return table
}

const TOML_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\' }

function unescapeToml(value: string): string {
  return value.replace(/\\(?:u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|(.))/gs, (match, short, long, char) => {
    if (short || long) {
      const code = parseInt(short ?? long, 16)
      return code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return TOML_ESCAPES[char] ?? match
  })
}

/**
 * Just enough TOML to read the MCP servers of Codex. Every value is consumed, so text inside multiline
 * strings or arrays is never taken for a table. Stops at the first thing it does not understand.
 */
function parseToml(text: string): TomlTable {
  const root = emptyTable()
  let position = 0

  const match = (pattern: RegExp): string | null => {
    pattern.lastIndex = position
    const found = pattern.exec(text)
    if (!found) return null
    position = pattern.lastIndex
    return found[1] ?? found[0]
  }
  const skipSpace = (): void => { match(/(?:\s|#[^\n]*)*/y) }
  const expect = (pattern: RegExp): void => {
    if (match(pattern) === null) throw new Error('Unsupported TOML')
  }

  const readKey = (): string[] => {
    const path: string[] = []
    do {
      match(/[ \t]*/y)
      const quoted = match(/"((?:\\.|[^"\\\n])*)"/y)
      const key = quoted !== null ? unescapeToml(quoted) : match(/'([^'\n]*)'/y) ?? match(/[A-Za-z0-9_-]+/y)
      if (key === null) throw new Error('Unsupported TOML')
      path.push(key)
      match(/[ \t]*/y)
    } while (match(/\./y) !== null)
    return path
  }

  const readPair = (table: TomlTable): void => {
    const path = readKey()
    expect(/=/y)
    const value = readValue()
    tableAt(table, path.slice(0, -1))[path[path.length - 1]] = value
  }

  const readValue = (): unknown => {
    match(/[ \t]*/y)
    const multiline = match(/"""\r?\n?((?:\\[\s\S]|[^\\])*?"{0,2})"""/y)
    if (multiline !== null) return unescapeToml(multiline.replace(/\\\r?\n\s*/g, ''))
    const literalBlock = match(/'''\r?\n?([\s\S]*?'{0,2})'''/y)
    if (literalBlock !== null) return literalBlock
    const basic = match(/"((?:\\.|[^"\\\n])*)"/y)
    if (basic !== null) return unescapeToml(basic)
    const literal = match(/'([^'\n]*)'/y)
    if (literal !== null) return literal
    if (match(/\[/y) !== null) {
      const items: unknown[] = []
      for (;;) {
        skipSpace()
        if (match(/\]/y) !== null) return items
        items.push(readValue())
        skipSpace()
        match(/,/y)
      }
    }
    if (match(/\{/y) !== null) {
      const table = emptyTable()
      for (;;) {
        skipSpace()
        if (match(/\}/y) !== null) return table
        readPair(table)
        skipSpace()
        match(/,/y)
      }
    }
    const bare = match(/[^,\]}\r\n#]+/y)
    if (bare === null) throw new Error('Unsupported TOML')
    return { bare: bare.trim() }
  }

  try {
    let table = root
    for (;;) {
      skipSpace()
      if (position >= text.length) break
      if (match(/\[\[/y) !== null) {
        readKey()
        expect(/\]\]/y)
        table = emptyTable()
      } else if (match(/\[/y) !== null) {
        table = tableAt(root, readKey())
        expect(/\]/y)
      } else {
        readPair(table)
      }
    }
  } catch {
    // Whatever was read before stays usable.
  }
  return root
}

async function readText(path: string): Promise<string> {
  try {
    return (await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}

async function claudeServers(paths: DbxServerPaths): Promise<Definition[]> {
  const directory = (paths.env ?? process.env).CLAUDE_CONFIG_DIR || (paths.home ?? homedir())
  try {
    const config: unknown = JSON.parse(await readText(join(directory, '.claude.json')))
    return isRecord(config) ? definitions(config.mcpServers) : []
  } catch {
    return []
  }
}

async function codexServers(paths: DbxServerPaths): Promise<Definition[]> {
  const directory = (paths.env ?? process.env).CODEX_HOME || join(paths.home ?? homedir(), '.codex')
  return definitions(parseToml(await readText(join(directory, 'config.toml'))).mcp_servers)
}

function isDbxServer(server: Definition): boolean {
  return server.name === 'dbx' || [server.command, ...server.args].some((value) => value.includes('dbx-mcp'))
}

/**
 * The DBX server of a provider: its own definition, else the `dbx` one of the other provider, else the
 * installed binary.
 */
export async function findDbxServer(provider: AgentProvider, paths: DbxServerPaths = {}): Promise<DbxServer | null> {
  const other: AgentProvider = provider === 'claude' ? 'codex' : 'claude'
  const read = (source: AgentProvider): Promise<Definition[]> => (
    source === 'claude' ? claudeServers(paths) : codexServers(paths)
  )
  const own = await read(provider)
  const ownServer = own.find((server) => server.name === 'dbx') ?? own.find(isDbxServer)
  if (ownServer) return { ...ownServer, definedIn: provider }
  const borrowed = (await read(other)).find((server) => server.name === 'dbx')
  if (borrowed) return { ...borrowed, definedIn: other }

  const binary = join(
    paths.home ?? homedir(),
    '.dbx',
    'bin',
    (paths.platform ?? process.platform) === 'win32' ? 'dbx-mcp.exe' : 'dbx-mcp',
  )
  return existsSync(binary) ? { name: 'dbx', command: binary, args: [], env: {} } : null
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Windows `spawn` does not search PATHEXT, so `npx` must be found as `npx.cmd`. */
function resolveWindowsCommand(command: string, env: NodeJS.ProcessEnv): string {
  if (extname(command) && isFile(command)) return command
  const extensions = (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
  const directories = /[\\/]/.test(command) ? [''] : (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)
  for (const directory of directories) {
    const base = directory ? join(directory, command) : command
    for (const candidate of extname(command) ? [base] : extensions.map((extension) => `${base}${extension}`)) {
      if (isFile(candidate)) return candidate
    }
  }
  return command
}

interface ServerProcess {
  child: ChildProcess
  close: () => void
}

function startServer(server: DbxServer, env: NodeJS.ProcessEnv): ServerProcess {
  const command = process.platform === 'win32' ? resolveWindowsCommand(server.command, env) : server.command
  const batch = process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(command)
  if (!batch) {
    const child = spawn(command, server.args, { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    return {
      child,
      close: () => {
        child.stdin?.end()
        child.kill()
      },
    }
  }

  // Batch files only run through cmd.exe. Inside double quotes it reads everything literally except
  // these characters, which are rejected instead of escaped.
  const values = [command, ...server.args]
  if (values.some((value) => /["%\r\n]/.test(value))) throw new Error('Unsupported characters')
  const line = values.map((value) => `"${value.replace(/(\\+)$/, '$1$1')}"`).join(' ')
  const child = spawn(env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    windowsVerbatimArguments: true,
  })
  return {
    child,
    close: () => {
      if (child.pid === undefined || child.exitCode !== null) return
      // Killing cmd.exe alone would leave the server running.
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
        .on('error', () => child.kill())
    },
  }
}

/** Splits a markdown table row on the pipes that are not escaped. */
function tableCells(row: string): string[] {
  return row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim())
}

/** Null when the text is neither a connection table nor the notice that there are none. */
export function parseDbxConnections(text: string): DbxConnection[] | null {
  const rows = text.split(/\r?\n/).filter((line) => line.trim().startsWith('|')).map(tableCells)
  const headers = rows[0]?.map((cell) => cell.toLowerCase()) ?? []
  const idColumn = headers.indexOf('id')
  const nameColumn = headers.indexOf('name')
  const typeColumn = headers.indexOf('type')
  if (idColumn < 0 || nameColumn < 0) return /\bno\b.*\bconnections\b/i.test(text) ? [] : null

  return rows.slice(1).flatMap((cells) => {
    const id = cells[idColumn]
    // The separator row has only dashes.
    if (!isEnvironmentId(id) || /^:?-+:?$/.test(id)) return []
    return [{ id, name: cells[nameColumn] || id, type: cells[typeColumn] ?? '' }]
  })
}

function requestConnections(server: DbxServer, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<DbxConnectionsResult> {
  return new Promise((resolve) => {
    const failure = (message: string): DbxConnectionsResult => ({ status: 'error', message })
    let process_: ServerProcess
    try {
      process_ = startServer(server, env)
    } catch {
      resolve(failure('DBX could not be started.'))
      return
    }
    const { child, close } = process_
    let buffer = ''
    let settled = false

    const finish = (result: DbxConnectionsResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      close()
      resolve(result)
    }
    const timer = setTimeout(() => finish(failure('DBX did not answer in time.')), timeoutMs)
    const send = (message: Record<string, unknown>): void => {
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    }

    const receive = (line: string): void => {
      let message: unknown
      try {
        message = JSON.parse(line)
      } catch {
        return
      }
      if (!isRecord(message) || (message.id !== 1 && message.id !== 2)) return
      if (message.error !== undefined) {
        finish(failure('DBX could not list the connections.'))
      } else if (message.id === 1) {
        send({ method: 'notifications/initialized' })
        send({ id: 2, method: 'tools/call', params: { name: 'dbx_list_connections', arguments: {} } })
      } else {
        const result = isRecord(message.result) ? message.result : {}
        const content = Array.isArray(result.content) ? result.content[0] as unknown : undefined
        const text = isRecord(content) && typeof content.text === 'string' ? content.text : ''
        const connections = result.isError === true ? null : parseDbxConnections(text)
        finish(connections ? { status: 'ok', connections } : failure('DBX could not list the connections.'))
      }
    }

    child.on('error', () => finish(failure('DBX could not be started.')))
    child.on('close', () => finish(failure('DBX closed before listing the connections.')))
    child.stdin?.on('error', () => undefined)
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (data: string) => {
      buffer += data
      for (let end = buffer.indexOf('\n'); end >= 0 && !settled; end = buffer.indexOf('\n')) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        receive(line)
      }
      if (buffer.length > MAX_OUTPUT_CHARS) finish(failure('DBX could not list the connections.'))
    })
    send({
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'yira', version: '1' } },
    })
  })
}

/** The connections one server knows. Only id, name and type leave this module. */
export function listServerConnections(
  server: DbxServer,
  options: { env?: NodeJS.ProcessEnv; timeoutMs?: number } = {},
): Promise<DbxConnectionsResult> {
  const env: NodeJS.ProcessEnv = { ...(options.env ?? process.env), ...server.env }
  // Yira may itself run inside a scoped session; the list is what can be chosen.
  delete env[DBX_SCOPE_VARIABLE]
  return requestConnections(server, env, options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
}

/** Every connection DBX knows, from the first agent that has it set up. */
export async function listDbxConnections(
  options: DbxServerPaths & { timeoutMs?: number } = {},
): Promise<DbxConnectionsResult> {
  const server = await findDbxServer('claude', options) ?? await findDbxServer('codex', options)
  return server ? listServerConnections(server, options) : { status: 'not-found' }
}
