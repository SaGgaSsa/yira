import assert from 'node:assert/strict'
import test from 'node:test'
import {
  composeProjectName,
  environmentsForWorkspaces,
  findEnvironmentConnection,
  normalizeEnvironmentIds,
  normalizeEnvironments,
} from './environments'

const environment = {
  id: 'env-a',
  name: 'cliente-a',
  workspaceIds: ['server', 'web'],
  variablesFile: 'D:\\entornos\\cliente-a.env',
  variablesMode: 'session',
}

test('normalizeEnvironments keeps valid entries and drops broken or repeated ones', () => {
  assert.deepEqual(normalizeEnvironments([environment]), [environment])
  assert.deepEqual(normalizeEnvironments('nothing'), [])
  assert.deepEqual(normalizeEnvironments([
    environment,
    null,
    { ...environment, id: 'env-b', name: ' CLIENTE-A ' },
    { ...environment, name: 'other' },
    { ...environment, id: 'env-c', name: '' },
    { ...environment, id: 'env,d', name: 'd' },
  ]), [environment])
})

test('normalizeEnvironments falls back to a query-only environment when the file path is not absolute', () => {
  const [result] = normalizeEnvironments([{ ...environment, variablesFile: 'cliente-a.env', variablesMode: 'x', workspaceIds: ['web', 'web', 3] }])
  assert.equal(result?.variablesFile, '')
  assert.equal(result?.variablesMode, 'compose')
  assert.deepEqual(result?.workspaceIds, ['web'])
})

test('normalizeEnvironmentIds rejects repeated and malformed ids', () => {
  assert.deepEqual(normalizeEnvironmentIds(['a', 'b']), ['a', 'b'])
  assert.deepEqual(normalizeEnvironmentIds([]), [])
  assert.equal(normalizeEnvironmentIds(['a', 'a']), null)
  assert.equal(normalizeEnvironmentIds(['a b']), null)
  assert.equal(normalizeEnvironmentIds('a'), null)
})

test('environmentsForWorkspaces filters by any of the workspaces', () => {
  const list = normalizeEnvironments([environment, { ...environment, id: 'env-b', name: 'b', workspaceIds: ['mobile'] }])
  assert.deepEqual(environmentsForWorkspaces(list, ['web']).map(({ id }) => id), ['env-a'])
  assert.deepEqual(environmentsForWorkspaces(list, []), [])
})

test('findEnvironmentConnection uses the connection with the same name, if there is only one', () => {
  const connection = (id: string, name: string) => ({ id, name, type: 'sqlite' })
  const list = [connection('1', 'cliente-a'), connection('2', 'Cliente-A'), connection('3', 'B'), connection('4', 'c'), connection('5', 'c')]
  assert.deepEqual(findEnvironmentConnection(' cliente-a ', list), { status: 'ok', connection: list[0] })
  assert.deepEqual(findEnvironmentConnection('b', list), { status: 'ok', connection: list[2] })
  assert.deepEqual(findEnvironmentConnection('CLIENTE-A', list), { status: 'repeated' })
  assert.deepEqual(findEnvironmentConnection('c', list), { status: 'repeated' })
  assert.deepEqual(findEnvironmentConnection('d', list), { status: 'missing' })
})

test('composeProjectName gives a name Docker Compose accepts', () => {
  assert.equal(composeProjectName('cliente-a'), 'cliente-a')
  assert.equal(composeProjectName(' Cliente Ñandú (local) '), 'cliente-nandu-local')
  assert.equal(composeProjectName('---'), 'environment')
})
