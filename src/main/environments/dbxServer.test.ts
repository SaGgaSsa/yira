import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { findDbxServer, listDbxConnections, parseDbxConnections } from './dbxServer'

const TABLE = [
  '| ID | Name | Group Path | Type | Host | Port | Database | Note |',
  '|----|------|------------|------|------|------|----------|------|',
  '| id-1 | Client \\| one | group | postgres | secret-host | 5432 | app | secret note |',
  '| id-2 | Client two | | mysql | other-host | 3306 | app | |',
].join('\n')

async function temporaryHome(t: TestContext): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'yira-dbx-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  return home
}

async function writeClaudeConfig(home: string, mcpServers: unknown): Promise<void> {
  await writeFile(join(home, '.claude.json'), JSON.stringify({ mcpServers }))
}

async function writeCodexConfig(home: string, toml: string): Promise<void> {
  await mkdir(join(home, '.codex'), { recursive: true })
  await writeFile(join(home, '.codex', 'config.toml'), toml)
}

test('reads the DBX server of each agent from its own configuration', async (t) => {
  const home = await temporaryHome(t)
  await writeClaudeConfig(home, {
    other: { command: 'other' },
    databases: { type: 'stdio', command: 'npx', args: ['-y', 'dbx-mcp'], env: { DBX_HOME: '/data' } },
  })
  await writeCodexConfig(home, [
    'notes = """',
    '[mcp_servers.dbx]',
    'command = "inside a string"',
    '"""',
    'list = [',
    '  ["a", \'b\'], # comment',
    ']',
    '[projects.\'c:\\work\']',
    'trust_level = "trusted"',
    '[mcp_servers.dbx]',
    'command = "C:\\\\tools\\\\dbx-mcp.exe" # comment',
    'args = [',
    '  "--one",',
    "  'two',",
    ']',
    'startup_timeout_sec = 20',
    '[mcp_servers.dbx.env]',
    'DBX_HOME = \'D:\\data\'',
    '[other]',
    'command = "ignored"',
  ].join('\r\n'))

  assert.deepEqual(await findDbxServer('claude', { home, env: {} }), {
    name: 'databases',
    command: 'npx',
    args: ['-y', 'dbx-mcp'],
    env: { DBX_HOME: '/data' },
    definedIn: 'claude',
  })
  assert.deepEqual(await findDbxServer('codex', { home, env: {} }), {
    name: 'dbx',
    command: 'C:\\tools\\dbx-mcp.exe',
    args: ['--one', 'two'],
    env: { DBX_HOME: 'D:\\data' },
    definedIn: 'codex',
  })
})

test('reads inline env tables and honors CODEX_HOME and CLAUDE_CONFIG_DIR', async (t) => {
  const home = await temporaryHome(t)
  const claude = join(home, 'claude-dir')
  const codex = join(home, 'codex-dir')
  await mkdir(claude)
  await mkdir(codex)
  await writeClaudeConfig(claude, { dbx: { command: 'claude-dbx' } })
  await writeFile(join(codex, 'config.toml'), '[mcp_servers]\ndbx = { command = "codex-dbx", env = { "A" = "1" } }\n')
  const env = { CLAUDE_CONFIG_DIR: claude, CODEX_HOME: codex }

  assert.equal((await findDbxServer('claude', { home, env }))?.command, 'claude-dbx')
  assert.deepEqual((await findDbxServer('codex', { home, env }))?.env, { A: '1' })
})

test('falls back to the dbx server of the other agent, then to the installed binary', async (t) => {
  const home = await temporaryHome(t)
  assert.equal(await findDbxServer('claude', { home, env: {} }), null)

  await mkdir(join(home, '.dbx', 'bin'), { recursive: true })
  await writeFile(join(home, '.dbx', 'bin', 'dbx-mcp'), '')
  assert.deepEqual(await findDbxServer('codex', { home, env: {}, platform: 'linux' }), {
    name: 'dbx',
    command: join(home, '.dbx', 'bin', 'dbx-mcp'),
    args: [],
    env: {},
  })

  await writeClaudeConfig(home, { dbx: { command: 'from-claude' } })
  const borrowed = await findDbxServer('codex', { home, env: {} })
  assert.equal(borrowed?.command, 'from-claude')
  assert.equal(borrowed?.definedIn, 'claude')
})

test('parses the connection table without hosts or notes', () => {
  assert.deepEqual(parseDbxConnections(TABLE), [
    { id: 'id-1', name: 'Client | one', type: 'postgres' },
    { id: 'id-2', name: 'Client two', type: 'mysql' },
  ])
  assert.deepEqual(parseDbxConnections('No connections configured in DBX.'), [])
  assert.equal(parseDbxConnections('Something failed'), null)
})

const FAKE_SERVER = `
let buffer = ''
const answer = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
process.stdin.on('data', (data) => {
  buffer += data
  for (let end = buffer.indexOf('\\n'); end >= 0; end = buffer.indexOf('\\n')) {
    const message = JSON.parse(buffer.slice(0, end))
    buffer = buffer.slice(end + 1)
    if (process.env.FAKE_MODE === 'silent') continue
    if (message.method === 'initialize') answer(message.id, {})
    if (message.method === 'tools/call' && message.params.name === 'dbx_list_connections') {
      const scoped = process.env.DBX_MCP_SCOPE_CONNECTION_IDS !== undefined
      answer(message.id, { content: [{ type: 'text', text: scoped ? 'scoped' : process.env.FAKE_TABLE }] })
    }
  }
})
setInterval(() => {}, 1000)
`

async function fakeServerHome(t: TestContext, mode = 'answer'): Promise<{ home: string; env: NodeJS.ProcessEnv; script: string }> {
  const home = await temporaryHome(t)
  const script = join(home, 'fake server.mjs')
  await writeFile(script, FAKE_SERVER)
  await writeClaudeConfig(home, {
    dbx: { command: process.execPath, args: [script], env: { FAKE_TABLE: TABLE, FAKE_MODE: mode } },
  })
  const env = { ...process.env, CLAUDE_CONFIG_DIR: home, CODEX_HOME: home, DBX_MCP_SCOPE_CONNECTION_IDS: 'id-9' }
  return { home, env, script }
}

test('lists every connection through the MCP server and closes it', async (t) => {
  const { home, env } = await fakeServerHome(t)
  assert.deepEqual(await listDbxConnections({ home, env }), {
    status: 'ok',
    connections: [
      { id: 'id-1', name: 'Client | one', type: 'postgres' },
      { id: 'id-2', name: 'Client two', type: 'mysql' },
    ],
  })
})

test('runs a batch file server on Windows', { skip: process.platform !== 'win32' }, async (t) => {
  const { home, env, script } = await fakeServerHome(t)
  await writeFile(join(home, 'dbx shim.cmd'), `@"${process.execPath}" %*\r\n`)
  await writeClaudeConfig(home, {
    dbx: { command: join(home, 'dbx shim'), args: [script], env: { FAKE_TABLE: 'No connections configured in DBX.' } },
  })
  assert.deepEqual(await listDbxConnections({ home, env }), { status: 'ok', connections: [] })
})

test('reports a server that does not answer, cannot start or is not configured', async (t) => {
  const silent = await fakeServerHome(t, 'silent')
  assert.deepEqual(await listDbxConnections({ ...silent, timeoutMs: 300 }), {
    status: 'error',
    message: 'DBX did not answer in time.',
  })

  await writeClaudeConfig(silent.home, { dbx: { command: join(silent.home, 'missing.exe') } })
  assert.equal((await listDbxConnections(silent)).status, 'error')

  await writeClaudeConfig(silent.home, {})
  assert.deepEqual(await listDbxConnections(silent), { status: 'not-found' })
})
