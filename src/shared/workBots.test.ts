import assert from 'node:assert/strict'
import test from 'node:test'
import { assignedBotId, normalizeWorkStageBots } from './workBots'

test('keeps the bot of each stage and its workspaces', () => {
  const bots = { test: { botId: 'bot-a', workspaces: { server: 'bot-b', web: null } }, review: { botId: 'bot-c' } }
  assert.deepEqual(normalizeWorkStageBots(bots), bots)
})

test('leaves out what says nothing and the workspaces of the design', () => {
  assert.deepEqual(normalizeWorkStageBots({
    design: { botId: 'bot-a', workspaces: { server: 'bot-b' } }, implement: {}, test: { workspaces: {} }, close: { botId: 'x' },
  }), { design: { botId: 'bot-a' } })
})

test('rejects what is not valid', () => {
  for (const value of [null, [], 'x', { test: null }, { test: { botId: 'x' } }, { test: { workspaces: { server: 'x' } } }, { test: { workspaces: { '': null } } }]) {
    assert.equal(normalizeWorkStageBots(value), null)
  }
})

test('the choice of a workspace comes before the one of the stage', () => {
  const bots = { test: { botId: 'bot-a', workspaces: { server: 'bot-b', web: null } } }
  assert.equal(assignedBotId(bots, 'test', 'server'), 'bot-b')
  assert.equal(assignedBotId(bots, 'test', 'web'), undefined)
  assert.equal(assignedBotId(bots, 'test', 'other'), 'bot-a')
  assert.equal(assignedBotId(bots, 'test'), 'bot-a')
  assert.equal(assignedBotId(bots, 'review', 'server'), undefined)
  assert.equal(assignedBotId(undefined, 'test', 'server'), undefined)
})
