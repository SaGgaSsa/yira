import React from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentUsageSource } from '@shared/types'

export const activityPanelClass = 'rounded-xl border border-border-subtle bg-bg-tertiary p-4'

export function getProviderColor(provider: AgentUsageSource): string {
  if (provider === 'claude') return 'var(--agent-claude)'
  if (provider === 'codex') return 'var(--agent-codex)'
  return 'var(--agent-opencode)'
}

export function ActivityEmptyState(): React.ReactElement {
  const { t } = useTranslation()
  return <p className="text-xs text-text-secondary">{t('activity.noPeriodData')}</p>
}
