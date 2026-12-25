import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import type { AgentUsageHistorySnapshot, WorkspaceMetadata } from '@shared/types'
import { i18n, initializeI18n } from '@/i18n'
import { buildWorkspaceActivityCards } from '@/utils/workspaceActivity'
import { ProviderBreakdown } from './activity/ProviderBreakdown'

// These tests pass the cards in. The hook behind WorkspaceActivityScreen is stubbed because it
// reaches the terminal runtime, and xterm cannot be imported under Node.
registerHooks({
  load: (url, context, nextLoad) => url.endsWith('/hooks/useWorkspaceActivityCards.ts')
    ? { format: 'module', source: 'export const useWorkspaceActivityCards = () => []', shortCircuit: true }
    : nextLoad(url, context),
})
const { WorkspaceActivityView } = await import('./WorkspaceActivityView')

await initializeI18n('en')

const allAgents = { claude: { enabled: true }, codex: { enabled: true } }
const claudeOnly = { claude: { enabled: true }, codex: { enabled: false } }
const opencodeAgents = { ...allAgents, opencode: { enabled: true } }

const opencodeHistory: AgentUsageHistorySnapshot = {
  updatedAt: '2026-01-01T12:00:00.000Z',
  period: 'today',
  providers: ['claude', 'opencode'],
  indexing: false,
  totals: {
    total: 300,
    input: 100,
    output: 100,
    cacheRead: 50,
    cacheWrite: 30,
    reasoning: 20,
    messages: 12,
    sessions: 2,
  },
  series: { bucket: 'hour', points: [] },
  byModel: [],
  byWorkspace: [],
  byProvider: [
    { provider: 'claude', tokens: 200, requests: 4 },
    { provider: 'opencode', tokens: 100, requests: 8 },
  ],
  recentSessions: [],
}

function workspace(id: string, name = id, agentProvider?: 'claude' | 'codex'): WorkspaceMetadata {
  return {
    id,
    name,
    path: `/workspaces/${id}`,
    config: {
      type: 'canvas', sourceControlRepositoryPaths: [], workspacePanelOpen: false,
      sourceControlViewMode: 'list', agentProviders: { claude: { enabled: false, args: [] }, codex: { enabled: false, args: [] } }, agentProvider,
    },
  }
}

function renderView(markup: React.ReactElement): string {
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}>{markup}</I18nextProvider>)
}

test('renders compact visited workspaces and the usage dashboard', () => {
  const cards = buildWorkspaceActivityCards({
    workspaces: [workspace('visited'), workspace('saved')], sessionActiveIds: new Set(['visited']),
    attentionCounts: {}, terminalCounts: { visited: 2 }, activeWorkspaceId: 'visited', recentOutputCounts: { visited: 1 },
  })
  const markup = renderView(
    <WorkspaceActivityView
      agents={allAgents}
      cards={cards}
      onOpenWorkspace={() => undefined}
      onGoToTerminal={() => undefined}
    />,
  )
  assert.match(markup, /data-activity-card="visited"/)
  assert.doesNotMatch(markup, /data-activity-card="saved"/)
  assert.match(markup, /Total tokens/)
  assert.match(markup, /Plan limits/)
  assert.match(markup, /By workspace/)
  assert.match(markup, /By model/)
  assert.match(markup, /Tokens per hour/)
  assert.match(markup, /No data in this period/)
})

test('shows a single-line empty state for an empty visited-workspace strip', () => {
  const markup = renderView(
    <WorkspaceActivityView
      agents={allAgents}
      cards={[]}
      onOpenWorkspace={() => undefined}
      onGoToTerminal={() => undefined}
    />,
  )
  assert.match(markup, /data-activity-empty="true"/)
  assert.match(markup, /Only workspaces visited in this session appear/)
})

test('shows OpenCode as a usage source with requests and a provider row', () => {
  const markup = renderView(
    <WorkspaceActivityView
      agents={opencodeAgents}
      cards={[]}
      onOpenWorkspace={() => undefined}
      onGoToTerminal={() => undefined}
    />,
  )
  assert.match(markup, /data-agent-filter-provider="opencode"/)
  assert.match(markup, />Requests</)
  assert.match(markup, />Includes subagents</)
  assert.match(markup, />By agent</)

  const breakdown = renderView(<ProviderBreakdown history={opencodeHistory} />)
  assert.match(breakdown, /OpenCode/)
  assert.match(breakdown, /33% · 100 · 8 req/)
})

test('uses the open-workspace arrow and hides a disabled workspace agent', () => {
  const configured = workspace('codex-workspace', 'Codex workspace', 'codex')
  const cards = buildWorkspaceActivityCards({
    workspaces: [configured],
    sessionActiveIds: new Set(['codex-workspace']),
    attentionCounts: {},
    terminalCounts: {},
    activeWorkspaceId: null,
  })
  const markup = renderView(
    <WorkspaceActivityView
      agents={claudeOnly}
      cards={cards}
      onOpenWorkspace={() => undefined}
      onGoToTerminal={() => undefined}
    />,
  )
  assert.match(markup, /data-open-workspace-icon="arrow-up-right"/)
  assert.match(markup, /data-icon="ArrowUpRight"/)
  assert.doesNotMatch(markup, /data-agent-provider-chip="codex"/)
  assert.doesNotMatch(markup, /data-agent-filter-provider="codex"/)
})
