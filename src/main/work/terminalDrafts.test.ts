import assert from 'node:assert/strict'
import test from 'node:test'

import { TerminalDraftTracker, type TerminalDraftClearReason } from './terminalDrafts'

const target = { workspaceId: 'ws-1', tileId: 'tile-1' }

function draftAfter(...inputs: string[]): boolean {
  const tracker = new TerminalDraftTracker()
  for (const input of inputs) tracker.noteInput(target, input)
  return tracker.hasDraft(target)
}

test('typed or pasted text is a draft', () => {
  assert.equal(draftAfter('h'), true)
  assert.equal(draftAfter('two words'), true)
  assert.equal(draftAfter('á'), true)
  assert.equal(draftAfter('\t'), true)
  assert.equal(draftAfter('\u001b[200~line one\rline two\r\u001b[201~'), true)
  assert.equal(draftAfter('\u0016'), true)
  assert.equal(draftAfter('\u001bv'), true)
})

test('Enter and Ctrl+C leave no draft; Escape keeps it', () => {
  assert.equal(draftAfter('a', '\r'), false)
  assert.equal(draftAfter('a', '\u0003'), false)
  assert.equal(draftAfter('a', '\u001b'), true)
  assert.equal(draftAfter('run it\r'), false)
  assert.equal(draftAfter('\u001b[200~text\u001b[201~\r'), false)
})

test('keys that add a line do not send the draft', () => {
  assert.equal(draftAfter('a', '\u001b\r'), true)
  assert.equal(draftAfter('a', '\n'), true)
  assert.equal(draftAfter('a', '\\', '\r'), true)
  assert.equal(draftAfter('a', '\\', '\r', 'b', '\r'), false)
})

test('arrows, mouse, backspace and terminal replies do not change the state', () => {
  const keys = ['\u001b[A', '\u001b[D', '\u001bOB', '\u001b[<0;3;4M', '\u001b[<64;3;4M', '\u001b[M !!',
    '\u001b[I', '\u001b[12;40R', '\u001b]11;rgb:0000/0000/0000\u0007', '\u007f', '\u001b\r']
  for (const key of keys) {
    assert.equal(draftAfter(key), false, JSON.stringify(key))
    assert.equal(draftAfter('a', key), true, JSON.stringify(key))
  }
})

test('reports when a draft is sent, discarded or gone with the session', () => {
  const tracker = new TerminalDraftTracker()
  const reasons: TerminalDraftClearReason[] = []
  const unsubscribe = tracker.onChange((_target, reason) => reasons.push(reason))

  tracker.noteInput(target, 'a')
  tracker.noteInput(target, '\r')
  // Enter without a tracked draft may still send text.
  tracker.noteInput(target, '\r')
  tracker.noteInput(target, '\u0003')
  tracker.clear(target)
  tracker.noteInput(target, 'b')
  tracker.clear(target)
  assert.deepEqual(reasons, ['submitted', 'submitted', 'discarded', 'ended'])

  unsubscribe()
  tracker.noteInput(target, '\r')
  assert.equal(reasons.length, 4)
})

test('each tile has its own draft', () => {
  const tracker = new TerminalDraftTracker()
  tracker.noteInput(target, 'a')
  assert.equal(tracker.hasDraft({ workspaceId: 'ws-1', tileId: 'tile-2' }), false)
  assert.equal(tracker.hasDraft({ workspaceId: 'ws-2', tileId: 'tile-1' }), false)
})
