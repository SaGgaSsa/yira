import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { DbxConnectionsResult, Environment } from '@shared/environments'
import type { DbxServer } from './dbxServer'
import { buildEnvironmentLaunch, createNoDaemonCheck, parseVariablesFile } from './environmentLaunch'

function environment(overrides: Partial<Environment> = {}): Environment {
  return {
    id: 'env-1',
    name: 'Client Número 1',
    workspaceIds: ['ws-1'],
    variablesFile: '',
    variablesMode: 'compose',
    ...overrides,
  }
}

const server: DbxServer = { name: 'dbx', command: '/bin/dbx-mcp', args: [], env: { TOKEN: 'secret' }, definedIn: 'claude' }
const findServer = async (): Promise<DbxServer> => server
const connections = [
  { id: 'conn-1', name: 'Client Número 1', type: 'sqlite' },
  { id: 'conn-2', name: 'Two', type: 'sqlite' },
]
const listConnections = async (): Promise<DbxConnectionsResult> => ({ status: 'ok', connections })
const dbx = { dbxEnabled: true, findServer, listConnections }

async function variablesFile(t: TestContext, content: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'yira-environment-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, '.env')
  await writeFile(path, content)
  return path
}

test('does nothing without environments', async () => {
  const options = { environments: [], dbxEnabled: true, findServer: async () => { throw new Error('not used') } }
  assert.equal(await buildEnvironmentLaunch('claude', undefined, options), null)
  assert.equal(await buildEnvironmentLaunch('codex', { ids: [] }, options), null)
})

test('limits DBX to the connections of the chosen environments', async (t) => {
  const path = await variablesFile(t, 'A=1')
  const launch = await buildEnvironmentLaunch('claude', { ids: ['env-1', 'env-2'], requireVariables: true }, {
    environments: [
      environment({ variablesFile: path }),
      environment({ id: 'env-2', name: 'two' }),
    ],
    ...dbx,
  })
  assert.deepEqual(launch, {
    ids: ['env-1', 'env-2'],
    dbx: {
      name: 'dbx',
      command: '/bin/dbx-mcp',
      args: [],
      env: { TOKEN: 'secret', DBX_MCP_SCOPE_CONNECTION_IDS: 'conn-1,conn-2' },
    },
    // Variables only travel with a single environment.
    variables: {},
    instructions: [
      'This session can query these databases with the DBX tools:',
      '- Client Número 1: connection_id conn-1',
      '- Two: connection_id conn-2',
      'Always pass connection_id, never connection_name: DBX rejects some of them by name.',
      'Say which database each piece of data comes from.',
    ].join('\n'),
  })
})

test('gives no instructions for a single database', async () => {
  const launch = await buildEnvironmentLaunch('claude', { ids: ['env-1'] }, { environments: [environment()], ...dbx })
  assert.equal(launch?.instructions, undefined)
})

test('needs one DBX connection with the name of the environment', async () => {
  const launch = (name: string, listed: DbxConnectionsResult) => buildEnvironmentLaunch('claude', { ids: ['env-1'] }, {
    environments: [environment({ name })], ...dbx, listConnections: async () => listed,
  })
  const ok: DbxConnectionsResult = { status: 'ok', connections: [...connections, { id: 'conn-3', name: 'Two', type: 'mysql' }] }
  await assert.rejects(launch('three', ok), /DBX has no connection named "three"/)
  await assert.rejects(launch('two', ok), /DBX has several connections named "two"/)
  await assert.rejects(launch('two', { status: 'error', message: 'DBX did not answer in time.' }), /did not answer/)
})

test('with DBX off only the variables of the environment reach the session', async (t) => {
  const path = await variablesFile(t, 'A=1')
  const unused = async (): Promise<never> => { throw new Error('not used') }
  const launch = await buildEnvironmentLaunch('codex', { ids: ['env-1'] }, {
    environments: [environment({ variablesFile: path, variablesMode: 'session' })],
    dbxEnabled: false,
    findServer: unused,
    listConnections: unused,
    supportsNoDaemon: async () => true,
  })
  assert.deepEqual(launch, { ids: ['env-1'], noDaemon: true, variables: { A: '1' } })
})

test('Codex keeps the variables of its own DBX definition off the command line and avoids the daemon', async () => {
  const options = { environments: [environment()], ...dbx, supportsNoDaemon: async () => true }
  const own = await buildEnvironmentLaunch('codex', { ids: ['env-1'] }, {
    ...options,
    findServer: async () => ({ ...server, definedIn: 'codex' }),
  })
  assert.deepEqual(own?.dbx?.env, { DBX_MCP_SCOPE_CONNECTION_IDS: 'conn-1' })
  assert.equal(own?.noDaemon, true)

  const borrowed = await buildEnvironmentLaunch('codex', { ids: ['env-1'] }, options)
  assert.deepEqual(borrowed?.dbx?.env, { TOKEN: 'secret', DBX_MCP_SCOPE_CONNECTION_IDS: 'conn-1' })
})

test('fails when an environment was deleted or DBX is not set up', async () => {
  await assert.rejects(
    buildEnvironmentLaunch('claude', { ids: ['env-1', 'gone'] }, { environments: [environment()], ...dbx }),
    { message: 'An environment of this session no longer exists. Choose another one.' },
  )
  await assert.rejects(
    buildEnvironmentLaunch('claude', { ids: ['env-1'] }, { environments: [environment()], ...dbx, findServer: async () => null }),
    /DBX is not set up/,
  )
})

test('points Compose at the variables file or passes its variables to the session', async (t) => {
  const path = await variablesFile(t, '\uFEFF# comment\r\nexport A="two words" # note\r\n')
  const launch = (overrides: Partial<Environment>) => buildEnvironmentLaunch('claude', { ids: ['env-1'] }, {
    environments: [environment({ variablesFile: path, ...overrides })],
    ...dbx,
  })
  assert.deepEqual((await launch({}))?.variables, {
    COMPOSE_ENV_FILES: path,
    COMPOSE_PROJECT_NAME: 'client-numero-1',
  })
  assert.deepEqual((await launch({ variablesMode: 'session' }))?.variables, { A: 'two words' })
})

test('a missing variables file only fails when it is required', async () => {
  const path = join(tmpdir(), 'yira-no-such-dir', '.env')
  const options = { environments: [environment({ variablesFile: path })], ...dbx }
  assert.deepEqual((await buildEnvironmentLaunch('claude', { ids: ['env-1'] }, options))?.variables, {})
  await assert.rejects(
    buildEnvironmentLaunch('claude', { ids: ['env-1'], requireVariables: true }, options),
    { message: `The variables file of Client Número 1 is not there: ${path}` },
  )
})

test('parses quotes, comments and CRLF without expanding anything', () => {
  assert.deepEqual(parseVariablesFile([
    'PLAIN= value # comment',
    'HASH=a#b',
    'EMPTY=',
    'ONLY_COMMENT= # nothing',
    "SINGLE='$HOME \\n # kept'",
    'DOUBLE="say \\"hi\\" ${PLAIN}" # comment',
    'WINDOWS="C:\\new\\\\dir"',
    'MULTI="first',
    'SECOND=not a variable"',
    '  export   SPACED = x ',
    '# IGNORED=1',
    '1BAD=x',
    'no equals',
  ].join('\r\n')), {
    PLAIN: 'value',
    HASH: 'a#b',
    EMPTY: '',
    ONLY_COMMENT: '',
    SINGLE: '$HOME \\n # kept',
    DOUBLE: 'say "hi" ${PLAIN}',
    WINDOWS: 'C:\\new\\dir',
    MULTI: 'first\nSECOND=not a variable',
    SPACED: 'x',
  })
})

test('asks Codex for --no-daemon once, and again only after a failure', async () => {
  let calls = 0
  const supported = createNoDaemonCheck(async () => {
    calls += 1
    if (calls === 1) throw new Error('not found')
    return '      --no-daemon\n'
  })
  assert.equal(await supported(), false)
  assert.equal(await supported(), true)
  assert.equal(await supported(), true)
  assert.equal(calls, 2)
  assert.equal(await createNoDaemonCheck(async () => 'Usage: codex')(), false)
})
