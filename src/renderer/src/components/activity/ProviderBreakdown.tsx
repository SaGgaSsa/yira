import React from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentUsageHistorySnapshot } from '@shared/types'
import { formatCompactTokens } from '@/utils/agentUsagePanel'
import { agentProviderDetails } from '../AgentUsageIndicator'
import { activityPanelClass, ActivityEmptyState, getProviderColor } from './shared'

export function ProviderBreakdown({ history }: {
  history: AgentUsageHistorySnapshot | null
}): React.ReactElement {
  const { t } = useTranslation()
  const rows = [...(history?.byProvider ?? [])]
    .filter((row) => row.tokens > 0 || row.requests > 0)
    .sort((a, b) => b.tokens - a.tokens)
  const total = Math.max(1, history?.totals.total ?? 0)

  return (
    <section className={activityPanelClass}>
      <h2 className="mb-3 text-sm font-semibold text-text-primary">{t('activity.byAgent')}</h2>
      {rows.length === 0 ? <ActivityEmptyState /> : (
        <div className="space-y-2">
          {rows.map((row) => {
            const percent = row.tokens / total * 100
            const details = agentProviderDetails[row.provider]
            return (
              <div key={row.provider}>
                <div className="flex items-center gap-2 text-xs">
                  <img
                    className="size-3.5"
                    src={details.logoPath}
                    alt=""
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate text-text-primary">{details.label}</span>
                  <span className="shrink-0 text-text-secondary">
                    {Math.round(percent)}% · {formatCompactTokens(row.tokens)} · {t('activity.requestsValue', { value: formatCompactTokens(row.requests) })}
                  </span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-sm bg-bg-secondary">
                  <div
                    className="h-full"
                    style={{ width: `${percent}%`, background: getProviderColor(row.provider) }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
