import React from 'react'
import { useTranslation } from 'react-i18next'
import { WORK_STAGES } from '@shared/work'
import { isWorkActive, pendingInWorkspace, undeliveredMessages, worksInWorkspace } from '@/utils/workView'
import { workButtonClass, type WorkViewContext } from './shared'
import { WorkLane, workLaneColumns } from './WorkLane'
import { WorkPendingList } from './WorkPendingList'

export function WorkList({ context, workspaceId }: {
  context: WorkViewContext
  workspaceId: string
}): React.ReactElement {
  const { t } = useTranslation()
  const works = worksInWorkspace(context.snapshot.works, workspaceId)
  const active = works.filter(isWorkActive)
  const finished = works.filter((work) => !isWorkActive(work))
  const undelivered = active.flatMap((work) => undeliveredMessages(context.snapshot, context.sessions, context.now, work.id))

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-6 py-4">
      <WorkPendingList
        context={context}
        pending={pendingInWorkspace(context.snapshot, workspaceId)}
        undelivered={undelivered}
      />

      {active.length > 0 && (
        <section aria-label={t('work.list.boardLabel')} className="flex shrink-0 flex-col gap-2">
          {/* Narrow areas label each column inside its lane instead. */}
          <div aria-hidden="true" className={`${workLaneColumns} hidden px-[17px] @4xl:grid`}>
            {WORK_STAGES.map((stage) => (
              <span key={stage} className="nd-label text-text-secondary">{t(`work.stages.${stage}`)}</span>
            ))}
          </div>
          <ul className="flex flex-col gap-3">
            {active.map((work) => <WorkLane key={work.id} context={context} work={work} />)}
          </ul>
        </section>
      )}

      {works.length === 0 && <p className="text-sm text-text-secondary">{t('work.list.noMatches')}</p>}

      {finished.length > 0 && (
        <details className="shrink-0">
          <summary className="cursor-pointer text-sm text-text-secondary">
            {t('work.list.finished', { count: finished.length })}
          </summary>
          <ul className="mt-2 flex flex-col">
            {finished.map((work) => (
              <li key={work.id} className="flex flex-wrap items-center gap-3 border-t border-border py-2">
                <span className="font-mono text-xs text-text-secondary">{work.key}</span>
                <span className="min-w-0 flex-1 break-words text-sm text-text-primary">{work.title}</span>
                <span className="text-xs text-text-secondary">
                  {work.phase === 'done'
                    ? t('work.list.closed')
                    : t('work.list.discardedBecause', { reason: work.discardReason ?? '' })}
                </span>
                <button type="button" className={workButtonClass.link} onClick={() => context.openWork(work.id)}>
                  {t('work.list.open')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
