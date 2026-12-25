import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AgentActiveSession, WorkspaceMetadata } from '@shared/types'
import { initializeI18n } from '@/i18n'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

await initializeI18n('es')

const workspace = (id: string): WorkspaceMetadata => ({
  id,
  name: id,
  path: `/workspaces/${id}`,
  config: {
    type: 'canvas',
    sourceControlRepositoryPaths: [],
    workspacePanelOpen: false,
    sourceControlViewMode: 'list',
    agentProviders: { claude: { enabled: true, args: [] }, codex: { enabled: true, args: [] } },
  },
})

const session = (workspaceId: string, status: AgentActiveSession['status'], unseen: boolean): AgentActiveSession => ({
  sessionId: `${workspaceId}-${status}`,
  tileId: `${workspaceId}-${status}`,
  workspaceId,
  provider: 'claude',
  status,
  startedAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt: '2026-01-01T00:00:00.000Z',
  ...(unseen ? { unseen } : {}),
})

const render = (sessions: AgentActiveSession[]): string => renderToStaticMarkup(
  <WorkspaceSwitcher
    workspaces={[workspace('alpha'), workspace('beta')]}
    activeWorkspaceId="alpha"
    sessions={sessions}
    onSelect={() => undefined}
    onOpenHome={() => undefined}
  />,
)

test('marks a failure in another workspace until it is looked at', () => {
  const failed = render([session('beta', 'error', true)])
  assert.match(failed, /rounded-full bg-danger/)
  assert.ok(failed.includes('title="1 agente con error en otro workspace"'))

  const seen = render([session('beta', 'error', false)])
  assert.doesNotMatch(seen, /rounded-full/)
  assert.ok(seen.includes('title="alpha"'))

  assert.doesNotMatch(render([session('alpha', 'error', true)]), /rounded-full/)
})

test('an agent waiting in another workspace takes the mark over a failed one', () => {
  const markup = render([session('beta', 'error', true), session('beta', 'needs-input', false)])
  assert.match(markup, /rounded-full bg-warning/)
  assert.ok(markup.includes('title="1 agente esperando en otro workspace · 1 agente con error en otro workspace"'))
})
