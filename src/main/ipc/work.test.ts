import assert from 'node:assert/strict'
import test from 'node:test'
import { WORK_ACTION_NAMES } from '@shared/workApi'
import { createWorkCaller } from '../work/workCaller'
import { createWorkStore } from '../work/workStore'

function setUp() {
  const store = createWorkStore({ databasePath: ':memory:' })
  const calls: unknown[] = []
  const call = createWorkCaller({
    store,
    openSession: async (input) => {
      calls.push(input)
      return { workspaceId: 'web', tileId: 'tile-1', provider: 'claude' }
    },
    deliverMessage: async (messageId) => { calls.push(messageId) },
  })
  return { store, call, calls }
}

test('every action of the interface exists behind the channel', () => {
  const { store } = setUp()
  for (const name of WORK_ACTION_NAMES) {
    if (name === 'openSession' || name === 'deliverMessage') continue
    assert.equal(typeof store[name], 'function', name)
  }
  store.close()
})

test('rejects names outside the interface, including agent and lifecycle actions', async () => {
  const { store, call } = setUp()
  for (const name of ['close', 'submitTask', 'addDecision', 'registerSession', 'constructor', 7]) {
    await assert.rejects(call(name, []), /Invalid work action/)
  }
  await assert.rejects(call('snapshot', 'nope'), /Invalid work action/)
  store.close()
})

test('runs store actions and forwards the ones that belong to sessions', async () => {
  const { store, call, calls } = setUp()
  await call('createWork', [{ title: 'Customers', objective: 'Add them', criteria: ['Works'], workspaceIds: ['web'], flow: 'short' }])
  const snapshot = await call('snapshot', []) as ReturnType<typeof store.snapshot>
  assert.equal(snapshot.works[0]?.title, 'Customers')
  await call('openSession', [{ workId: 'w' }])
  await call('deliverMessage', ['m1'])
  assert.deepEqual(calls, [{ workId: 'w' }, 'm1'])
  store.close()
})
