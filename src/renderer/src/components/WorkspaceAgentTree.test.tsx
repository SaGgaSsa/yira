import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AgentActiveSession, WorkspaceMetadata } from '@shared/types'
import { initializeI18n } from '@/i18n'
import { WorkspaceAgentSummary, WorkspaceAgentTree } from './WorkspaceAgentTree'

await initializeI18n('es')

const workspace: WorkspaceMetadata = {
  id: 'alpha',
  name: 'Alpha',
  path: '/workspaces/alpha',
  config: {
    type: 'canvas',
    sourceControlRepositoryPaths: [],
    workspacePanelOpen: false,
    sourceControlViewMode: 'list',
    agentProviders: { claude: { enabled: true, args: [] }, codex: { enabled: true, args: [] } },
  },
}

const failedSession: AgentActiveSession = {
  sessionId: 'session-a',
  tileId: 'tile-a',
  workspaceId: 'alpha',
  provider: 'claude',
  status: 'error',
  statusDetail: 'Usage limit reached',
  title: 'Refactor alpha',
  startedAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt: '2026-01-01T00:00:00.000Z',
}

test('shows a failed agent with its label and the reported error', () => {
  const markup = renderToStaticMarkup(
    <WorkspaceAgentTree
      workspace={workspace}
      sessions={[failedSession]}
      onOpenAgent={() => undefined}
      onFocusAgentTerminal={() => undefined}
      pinnedTileIds={new Set()}
      onTogglePin={() => undefined}
    />,
  )
  assert.ok(markup.includes('aria-label="Refactor alpha, Falló · Usage limit reached"'))
  assert.match(markup, /rounded-full bg-danger/)
  assert.match(markup, /text-danger[^"]*">Falló</)
})

test('shows the stage and round of an agent opened from Work before its name', () => {
  const markup = renderToStaticMarkup(
    <WorkspaceAgentTree
      workspace={workspace}
      sessions={[failedSession, { ...failedSession, sessionId: 'session-b', tileId: 'tile-b' }]}
      onOpenAgent={() => undefined}
      onFocusAgentTerminal={() => undefined}
      pinnedTileIds={new Set()}
      onTogglePin={() => undefined}
      workLabels={new Map([['tile-a', { short: 'Test 2', full: 'Test, round 2' }]])}
    />,
  )
  assert.match(markup, />Test 2<\/span><span[^>]*>Refactor alpha</)
  assert.ok(markup.includes('aria-label="Test, round 2 · Refactor alpha, Falló'))
  assert.equal(markup.match(/Test 2</g)?.length, 1)
})

test('counts failed agents in the workspace summary after the waiting ones', () => {
  const markup = renderToStaticMarkup(
    <WorkspaceAgentSummary needsInputCount={1} failedCount={2} doneCount={0} workingCount={0} />,
  )
  assert.ok(markup.indexOf('1 esperando') >= 0)
  assert.ok(markup.indexOf('2 con error') > markup.indexOf('1 esperando'))
})
