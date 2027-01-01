import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { Environment } from '@shared/environments'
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

async function variablesFile(t: TestContext, content: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'yira-environment-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, '.env')
  await writeFile(path, content)
  return path
}

test('does nothing without environments', async () => {
  const options = { environments: [], dbxEnabled: true }
  assert.equal(await buildEnvironmentLaunch('claude', undefined, options), null)
  assert.equal(await buildEnvironmentLaunch('codex', { ids: [] }, options), null)
})

test('one environment limits DBX by its name', async () => {
  assert.deepEqual(await buildEnvironmentLaunch('claude', { ids: ['env-1'] }, { environments: [environment()], dbxEnabled: true }), {
    ids: ['env-1'],
    variables: { DBX_MCP_SCOPE_CONNECTION_NAME: 'Client Número 1' },
    instructions: [
      'This session works with these DBX connections, and no others:',
      '- Client Número 1',
      'Pass the name as connection_name. If DBX does not have one of them, tell the user instead of using another.',
    ].join('\n'),
  })
})

test('several environments only reach the agent as instructions', async (t) => {
  const path = await variablesFile(t, 'A=1')
  const launch = await buildEnvironmentLaunch('claude', { ids: ['env-1', 'env-2'] }, {
    environments: [environment({ variablesFile: path }), environment({ id: 'env-2', name: 'two' })],
    dbxEnabled: true,
  })
  assert.deepEqual(launch?.variables, {})
  assert.match(launch?.instructions ?? '', /- Client Número 1\n- two\n/)
  assert.match(launch?.instructions ?? '', /Say which database/)
})

test('with DBX off only the variables of the environment reach the session', async (t) => {
  const path = await variablesFile(t, 'A=1')
  const launch = await buildEnvironmentLaunch('codex', { ids: ['env-1'] }, {
    environments: [environment({ variablesFile: path, variablesMode: 'session' })],
    dbxEnabled: false,
    supportsNoDaemon: async () => true,
  })
  assert.deepEqual(launch, { ids: ['env-1'], noDaemon: true, variables: { A: '1' } })
})

test('fails when an environment was deleted', async () => {
  await assert.rejects(
    buildEnvironmentLaunch('claude', { ids: ['env-1', 'gone'] }, { environments: [environment()], dbxEnabled: true }),
    { message: 'An environment of this session no longer exists. Choose another one.' },
  )
})

test('points Compose at the variables file or passes its variables to the session', async (t) => {
  const path = await variablesFile(t, '\uFEFF# comment\r\nexport A="two words" # note\r\n')
  const launch = (overrides: Partial<Environment>) => buildEnvironmentLaunch('claude', { ids: ['env-1'] }, {
    environments: [environment({ variablesFile: path, ...overrides })],
    dbxEnabled: false,
  })
  assert.deepEqual((await launch({}))?.variables, {
    COMPOSE_ENV_FILES: path,
    COMPOSE_PROJECT_NAME: 'client-numero-1',
  })
  assert.deepEqual((await launch({ variablesMode: 'session' }))?.variables, { A: 'two words' })
})

test('a missing variables file only fails when it is required', async () => {
  const path = join(tmpdir(), 'yira-no-such-dir', '.env')
  const options = { environments: [environment({ variablesFile: path })], dbxEnabled: false }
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
