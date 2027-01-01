import React from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkReport, WorkReportResult } from '@shared/work'
import { agentProviderDetails } from '../AgentUsageIndicator'
import { BotAvatar } from '../botVisuals'
import type { WorkViewContext } from './shared'

const OUTCOME_DOT: Record<WorkReportResult['outcome'], string> = {
  passed: 'bg-success',
  failed: 'bg-danger',
  'not-tried': 'bg-warning',
  note: 'bg-border-visible',
}

/** What a test or review session gave. */
export function WorkReportCard({ context, report }: {
  context: WorkViewContext
  report: WorkReport
}): React.ReactElement {
  const { t } = useTranslation()
  const bot = context.bots.find((candidate) => candidate.id === report.botId)
  const provider = agentProviderDetails[report.provider].label
  const name = bot?.name ?? report.botName

  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-border-visible bg-bg-secondary" data-work-report="true">
      <div className="flex items-start gap-3 px-4 py-3">
        {bot && <BotAvatar icon={bot.icon} color={bot.color} />}
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-text-display">
            {name ?? provider}
            {name && <span className="ml-2 text-sm font-normal text-text-secondary">{provider}</span>}
          </h3>
          <p className="whitespace-pre-wrap break-words text-sm text-text-secondary">{report.summary}</p>
        </div>
      </div>
      <ul>
        {report.results.map((result, index) => (
          <li key={index} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-border px-4 py-2.5">
            <span className="flex w-36 shrink-0 items-center gap-1.5 text-sm text-text-secondary">
              <span className={`size-1.5 shrink-0 rounded-full ${OUTCOME_DOT[result.outcome]}`} aria-hidden="true" />
              {t(`work.report.outcome.${result.outcome}`)}
            </span>
            <div className="min-w-0 flex-[1_1_220px]">
              <h4 className="break-words text-base text-text-display">{result.subject}</h4>
              <p className="whitespace-pre-wrap break-words text-sm text-text-secondary">{result.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
