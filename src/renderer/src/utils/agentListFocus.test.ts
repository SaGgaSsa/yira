import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getAdjacentAgentRow,
  getAgentRowStep,
  isAgentListFocused,
  isAgentRowFocusedForTile,
  isAgentTypingKey,
} from './agentListFocus'

function key(value: string, modifiers: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}, altGraph = false) {
  return {
    key: value,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    getModifierState: (name: string) => altGraph && name === 'AltGraph',
    ...modifiers,
  }
}

test('only plain vertical arrows move through the list', () => {
  assert.equal(getAgentRowStep(key('ArrowDown')), 1)
  assert.equal(getAgentRowStep(key('ArrowUp')), -1)
  assert.equal(getAgentRowStep(key('ArrowLeft')), null)
  assert.equal(getAgentRowStep(key('ArrowDown', { ctrlKey: true, altKey: true })), null)
})

test('moves in screen order and stops at both ends', () => {
  const rows: HTMLElement[] = []
  const list = { querySelectorAll: () => rows }
  for (let index = 0; index < 3; index += 1) rows.push({ closest: () => list } as unknown as HTMLElement)
  assert.equal(getAdjacentAgentRow(rows[0], 1), rows[1])
  assert.equal(getAdjacentAgentRow(rows[2], -1), rows[1])
  assert.equal(getAdjacentAgentRow(rows[0], -1), null)
  assert.equal(getAdjacentAgentRow(rows[2], 1), null)
})

test('typing goes to the agent, shortcuts and row activation do not', () => {
  for (const event of [key('a'), key('A', { shiftKey: true }), key('Backspace'), key('Dead'), key('v', { ctrlKey: true })]) {
    assert.equal(isAgentTypingKey(event), true, event.key)
  }
  assert.equal(isAgentTypingKey(key('@', { ctrlKey: true, altKey: true }, true)), true)
  for (const event of [key('Enter'), key(' '), key('Tab'), key('Escape'), key('Shift'), key('c', { ctrlKey: true }), key('n', { altKey: true })]) {
    assert.equal(isAgentTypingKey(event), false, event.key)
  }
})

test('reports which tile the focused row belongs to', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const setActive = (activeElement: unknown): void => {
    Object.defineProperty(globalThis, 'document', { value: { activeElement }, configurable: true })
  }
  try {
    setActive({ matches: () => true, dataset: { agentTileId: 'tile-1' } })
    assert.equal(isAgentListFocused(), true)
    assert.equal(isAgentRowFocusedForTile('tile-1'), true)
    assert.equal(isAgentRowFocusedForTile('tile-2'), false)
    setActive({ matches: () => false, dataset: {} })
    assert.equal(isAgentListFocused(), false)
    assert.equal(isAgentRowFocusedForTile('tile-1'), false)
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
