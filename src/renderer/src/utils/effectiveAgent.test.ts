import assert from 'node:assert/strict'
import test from 'node:test'
import { getEffectiveAgentProvider, getEnabledAgentProviders, getEnabledUsageSources } from './effectiveAgent'

test('treats a disabled workspace agent as absent', () => {
  const config = { agentProvider: 'claude' as const }
  assert.equal(getEffectiveAgentProvider(config, { claude: { enabled: false }, codex: { enabled: true } }), undefined)
  assert.equal(getEffectiveAgentProvider(config, { claude: { enabled: true }, codex: { enabled: false } }), 'claude')
})

test('returns only globally enabled providers for Activity filters', () => {
  assert.deepEqual(
    getEnabledAgentProviders({ claude: { enabled: false }, codex: { enabled: true } }),
    ['codex'],
  )
})

test('adds OpenCode to the enabled usage sources only when it is on', () => {
  assert.deepEqual(
    getEnabledUsageSources({ claude: { enabled: true }, codex: { enabled: false }, opencode: { enabled: true } }),
    ['claude', 'opencode'],
  )
  assert.deepEqual(
    getEnabledUsageSources({ claude: { enabled: false }, codex: { enabled: true }, opencode: { enabled: false } }),
    ['codex'],
  )
})
