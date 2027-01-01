import assert from 'node:assert/strict'
import test from 'node:test'
import type { BotDefinition } from '@shared/bots'
import {
  autoApprovedYiraTools,
  buildAgentAccessArgs,
  buildBotLaunchArgs,
  buildBotMcpConfigJson,
  resolveTileBot,
} from './botLaunch'

test('claude bot adds the model and the role file', () => {
  assert.deepEqual(
    buildBotLaunchArgs({ provider: 'claude', model: 'sonnet', role: 'Be brief', roleFilePath: 'C:/roles/bot.md' }),
    ['--model', 'sonnet', '--append-system-prompt-file', 'C:/roles/bot.md'],
  )
})

test('claude bot without a role does not need a file path', () => {
  assert.deepEqual(buildBotLaunchArgs({ provider: 'claude', model: 'opus', role: '  ' }), ['--model', 'opus'])
})

test('claude bot with a role and no file path throws', () => {
  assert.throws(() => buildBotLaunchArgs({ provider: 'claude', model: '', role: 'Be brief' }), Error)
})

test('codex bot flattens the role to one line', () => {
  assert.deepEqual(
    buildBotLaunchArgs({ provider: 'codex', model: 'gpt-5', role: 'línea 1\r\nlínea "2" 50%' }),
    ['-m', 'gpt-5', '-c', "developer_instructions=línea 1 línea '2' 50％"],
  )
})

test('codex bot without model or role adds no flags', () => {
  assert.deepEqual(buildBotLaunchArgs({ provider: 'codex', model: '', role: '' }), [])
})

const mcp = { scriptPath: 'C:/app/yira-bot-mcp.mjs', bridgeFile: 'C:/home/bot-bridge.json', token: 'tok.en' }

test('claude bot with MCP adds the config path and auto-approved tools', () => {
  assert.deepEqual(
    buildBotLaunchArgs({
      provider: 'claude',
      model: 'sonnet',
      role: '',
      mcp: { ...mcp, claudeConfigPath: 'C:/home/tile.mcp.json', autoApprovedTools: ['sessions_search', 'bots_list'] },
    }),
    [
      '--model', 'sonnet',
      '--mcp-config=C:/home/tile.mcp.json',
      '--allowedTools=mcp__yira__sessions_search,mcp__yira__bots_list',
    ],
  )
})

test('claude bot with MCP and no approved tools skips allowedTools', () => {
  assert.deepEqual(
    buildBotLaunchArgs({ provider: 'claude', model: '', role: '', mcp: { ...mcp, claudeConfigPath: 'C:/x.json', autoApprovedTools: [] } }),
    ['--mcp-config=C:/x.json'],
  )
})

test('claude bot with MCP and no config path throws', () => {
  assert.throws(() => buildBotLaunchArgs({ provider: 'claude', model: '', role: '', mcp }), Error)
})

test('codex bot with MCP passes the server command and args', () => {
  assert.deepEqual(
    buildBotLaunchArgs({ provider: 'codex', model: 'gpt-5', role: '', mcp }),
    [
      '-m', 'gpt-5',
      '-c', 'mcp_servers.yira.command=node',
      '-c', "mcp_servers.yira.args=['C:/app/yira-bot-mcp.mjs','--bridge-file','C:/home/bot-bridge.json','--token','tok.en']",
    ],
  )
})

test('codex bot with a single quote in an MCP value throws', () => {
  assert.throws(
    () => buildBotLaunchArgs({ provider: 'codex', model: '', role: '', mcp: { ...mcp, scriptPath: "C:/o'brien/s.mjs" } }),
    Error,
  )
})

test('buildBotMcpConfigJson returns the Claude stdio server config', () => {
  assert.deepEqual(JSON.parse(buildBotMcpConfigJson(mcp)), {
    mcpServers: {
      yira: {
        type: 'stdio',
        command: 'node',
        args: ['C:/app/yira-bot-mcp.mjs', '--bridge-file', 'C:/home/bot-bridge.json', '--token', 'tok.en'],
      },
    },
  })
})

const reviewer: BotDefinition = {
  id: 'bot-1234',
  name: 'Reviewer',
  icon: 'eye',
  color: 'sky',
  provider: 'claude',
  model: 'haiku',
  description: '',
  role: 'Review the diff.',
  workspaces: { mode: 'selected', workspaceIds: ['ws-1'] },
  tools: ['session_read'],
  callable: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

test('a relaunched bot tile gets its role and tools, and its model only in a new conversation', () => {
  const tile = { workspaceId: 'ws-1', provider: 'claude' as const }
  const restored = { id: 'bot-1234', role: 'Review the diff.', tools: ['session_read'] }
  assert.deepEqual(resolveTileBot(reviewer, { ...tile, newConversation: true }), { ...restored, model: 'haiku' })
  assert.deepEqual(resolveTileBot(reviewer, { ...tile, newConversation: false }), { ...restored, model: '' })
  // The bot moved to another provider after the tile was saved.
  assert.deepEqual(
    resolveTileBot({ ...reviewer, provider: 'codex', model: 'gpt-5' }, { ...tile, newConversation: true }),
    { ...restored, model: '' },
  )
})

test('a tile whose bot is gone or no longer covers the workspace relaunches without it', () => {
  const tile = { provider: 'claude' as const, newConversation: false }
  assert.equal(resolveTileBot(null, { ...tile, workspaceId: 'ws-1' }), null)
  assert.equal(resolveTileBot(reviewer, { ...tile, workspaceId: 'ws-2' }), null)
})

test('auto-approves the read-only bot tools and every session tool', () => {
  assert.deepEqual(
    autoApprovedYiraTools(['session_read', 'session_open', 'bots_call'], ['work_context', 'ask_user']),
    ['session_read', 'bots_list', 'work_context', 'ask_user'],
  )
  assert.deepEqual(autoApprovedYiraTools(['session_create'], []), [])
})

test('adds the extra folders and keeps a writable session unrestricted', () => {
  for (const provider of ['claude', 'codex'] as const) {
    assert.deepEqual(
      buildAgentAccessArgs({ provider, addDirectories: ['C:/a', 'C:/b'] }),
      ['--add-dir', 'C:/a', '--add-dir', 'C:/b'],
    )
    assert.deepEqual(buildAgentAccessArgs({ provider }), [])
  }
})

test('a read-only session cannot edit, with flags that leave the prompt alone', () => {
  assert.deepEqual(
    buildAgentAccessArgs({ provider: 'claude', addDirectories: ['C:/a'], readOnly: true }),
    ['--add-dir', 'C:/a', '--disallowedTools=Edit,Write,NotebookEdit'],
  )
  // Codex refuses --add-dir in a read-only sandbox.
  assert.deepEqual(
    buildAgentAccessArgs({ provider: 'codex', addDirectories: ['C:/a'], readOnly: true }),
    ['--sandbox', 'read-only'],
  )
})

test('codex gets --no-daemon when asked', () => {
  assert.deepEqual(buildBotLaunchArgs({ provider: 'codex', model: '', role: '', noDaemon: true }), ['--no-daemon'])
})

test('edit-tools keeps Codex in its usual sandbox', () => {
  assert.deepEqual(
    buildAgentAccessArgs({ provider: 'claude', readOnly: 'edit-tools' }),
    ['--disallowedTools=Edit,Write,NotebookEdit'],
  )
  assert.deepEqual(
    buildAgentAccessArgs({ provider: 'codex', addDirectories: ['/extra'], readOnly: 'edit-tools' }),
    ['--add-dir', '/extra'],
  )
})
