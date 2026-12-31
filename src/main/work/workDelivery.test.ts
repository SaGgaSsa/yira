import assert from 'node:assert/strict'
import test from 'node:test'

import type { WorkMessage } from '@shared/work'

import { AgentSessionRegistry } from '../agents/registry'
import { TerminalDraftTracker } from './terminalDrafts'
import { sanitizeWorkMessageText, WorkDelivery } from './workDelivery'

const target = { workspaceId: 'ws-1', tileId: 'tile-1' }
const paste = (text: string): string => `\u001b[200~${text}\u001b[201~`

function message(id: string, text: string, tileId = 'tile-1'): WorkMessage {
  return { id, workspaceId: 'ws-1', tileId, workId: 'work-1', text, createdAt: '2026-12-31T00:00:00.000Z' }
}

/** Lets the pending promises of a delivery run. */
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

function setup(messages: WorkMessage[]) {
  let time = 0
  let nextHandle = 0
  const timers = new Map<number, { at: number; callback: () => void }>()
  const listeners = new Set<() => void>()
  const pending = [...messages]
  const delivered: string[] = []
  const written: string[] = []
  const state = { failWrites: false }
  const registry = new AgentSessionRegistry()
  const drafts = new TerminalDraftTracker()
  registry.register({ sessionId: 'session-1', provider: 'claude', ...target })

  const delivery = new WorkDelivery({
    store: {
      pendingMessages: () => [...pending],
      markMessageDelivered: (id) => {
        delivered.push(id)
        pending.splice(pending.findIndex((entry) => entry.id === id), 1)
        for (const listener of listeners) listener()
      },
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    registry,
    drafts,
    write: async (_target, data) => {
      if (state.failWrites) throw new Error('write failed')
      written.push(data)
    },
    now: () => time,
    setTimer: (callback, milliseconds) => {
      timers.set(++nextHandle, { at: time + milliseconds, callback })
      return nextHandle
    },
    clearTimer: (handle) => { timers.delete(handle as number) },
  })

  async function advance(milliseconds: number): Promise<void> {
    const end = time + milliseconds
    await flush()
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      timers.delete(due[0])
      time = due[1].at
      due[1].callback()
      await flush()
    }
    time = end
  }

  const status = (next: 'working' | 'needs-input' | 'done' | 'error'): void => {
    registry.applyAgentState('ws-1', 'tile-1', 'claude', next)
  }

  return {
    delivery, registry, drafts, written, delivered, pending, timers, state, advance, status,
    add: (next: WorkMessage) => {
      pending.push(next)
      for (const listener of listeners) listener()
    },
  }
}

test('pastes the message after the session stayed done, then sends it', async () => {
  const { delivery, written, delivered, timers, advance } = setup([message('m1', 'Answer\nsecond line')])
  delivery.start()

  await advance(1_499)
  assert.deepEqual(written, [])
  await advance(1)
  assert.deepEqual(written, [paste('Answer\nsecond line')])
  await advance(299)
  assert.equal(written.length, 1)
  await advance(1)
  assert.deepEqual(written, [paste('Answer\nsecond line'), '\r'])
  assert.deepEqual(delivered, ['m1'])
  assert.equal(timers.size, 0)
})

test('never writes while the agent works, asks or fails', async () => {
  for (const busy of ['working', 'needs-input', 'error'] as const) {
    const { delivery, written, advance, status } = setup([message('m1', 'Answer')])
    status(busy)
    delivery.start()
    await advance(10_000)
    assert.deepEqual(written, [], busy)

    status('done')
    await advance(1_800)
    assert.deepEqual(written, [paste('Answer'), '\r'], busy)
  }
})

test('waits for the draft to be sent, then for the session to settle again', async () => {
  const { delivery, drafts, written, advance } = setup([message('m1', 'Answer')])
  drafts.noteInput(target, 'half written')
  delivery.start()
  await advance(10_000)
  assert.deepEqual(written, [])

  drafts.noteInput(target, '\r')
  await advance(1_499)
  assert.deepEqual(written, [])
  await advance(301)
  assert.deepEqual(written, [paste('Answer'), '\r'])
})

test('sends the next message only after another turn', async () => {
  const { delivery, written, delivered, advance, status } = setup([message('m1', 'One'), message('m2', 'Two')])
  delivery.start()
  await advance(1_800)
  assert.deepEqual(delivered, ['m1'])

  await advance(10_000)
  assert.equal(written.length, 2)

  status('working')
  await advance(5_000)
  status('done')
  await advance(1_800)
  assert.deepEqual(written.slice(2), [paste('Two'), '\r'])
  assert.deepEqual(delivered, ['m1', 'm2'])
})

test('does not send when a draft or a dialog shows up after the paste, and never pastes twice', async () => {
  const drafted = setup([message('m1', 'Answer')])
  drafted.delivery.start()
  await drafted.advance(1_500)
  drafted.drafts.noteInput(target, 'x')
  await drafted.advance(5_000)
  assert.deepEqual(drafted.written, [paste('Answer')])
  assert.deepEqual(drafted.delivered, [])
  // The user sends the pasted text along with theirs.
  drafted.drafts.noteInput(target, '\r')
  await drafted.advance(5_000)
  assert.deepEqual(drafted.written, [paste('Answer')])
  assert.deepEqual(drafted.delivered, ['m1'])

  const asked = setup([message('m1', 'Answer')])
  asked.delivery.start()
  await asked.advance(1_500)
  asked.status('needs-input')
  await asked.advance(5_000)
  asked.drafts.noteInput(target, '\r')
  await asked.advance(5_000)
  assert.deepEqual(asked.written, [paste('Answer')])
  assert.deepEqual(asked.delivered, [])
  asked.status('done')
  await asked.advance(1_500)
  assert.deepEqual(asked.written, [paste('Answer'), '\r'])
  assert.deepEqual(asked.delivered, ['m1'])
})

test('pastes again after the user discards the pasted text', async () => {
  const { delivery, drafts, written, advance } = setup([message('m1', 'Answer')])
  delivery.start()
  await advance(1_500)
  drafts.noteInput(target, '\u0003')
  await advance(300)
  assert.deepEqual(written, [paste('Answer')])
  await advance(1_500)
  assert.deepEqual(written, [paste('Answer'), paste('Answer'), '\r'])
})

test('a failed write keeps the message and retries only on the next change', async () => {
  const { delivery, written, delivered, state, advance, add } = setup([message('m1', 'Answer')])
  state.failWrites = true
  delivery.start()
  await advance(10_000)
  assert.deepEqual(delivered, [])

  state.failWrites = false
  await advance(10_000)
  assert.deepEqual(written, [])
  add(message('m2', 'Later'))
  await advance(300)
  assert.deepEqual(delivered, ['m1'])
})

test('forceDeliver sends over a draft but only to a done session', async () => {
  const { delivery, drafts, written, delivered, advance, status } = setup([message('m1', 'Answer')])
  drafts.noteInput(target, 'half written')
  delivery.start()

  status('working')
  await assert.rejects(delivery.forceDeliver('m1'), /not waiting for input/)
  status('done')
  const forced = delivery.forceDeliver('m1')
  await advance(300)
  await forced
  assert.deepEqual(written, [paste('Answer'), '\r'])
  assert.deepEqual(delivered, ['m1'])
  assert.equal(drafts.hasDraft(target), false)
  await assert.rejects(delivery.forceDeliver('m1'), /no longer pending/)
})

test('messages of closed sessions stay pending and stop ends the delivery', async () => {
  const closed = setup([message('m1', 'Answer', 'tile-gone')])
  closed.delivery.start()
  await closed.advance(10_000)
  assert.deepEqual(closed.written, [])

  const stopped = setup([message('m1', 'Answer')])
  stopped.delivery.start()
  await stopped.advance(1_500)
  stopped.delivery.stop()
  await stopped.advance(10_000)
  assert.deepEqual(stopped.written, [paste('Answer')])
  assert.equal(stopped.timers.size, 0)
})

test('removes control characters that could act as keys', () => {
  assert.equal(
    sanitizeWorkMessageText('a\r\nb\rc\td\u001b[201~e\u0003f\u009bg'),
    'a\nb\nc\td[201~efg',
  )
})
