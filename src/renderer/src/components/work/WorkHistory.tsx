import React, { useState } from 'react'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Work } from '@shared/work'
import { filterFinishedWorks, formatWorkTime, type FinishedResultFilter } from '@/utils/workView'
import { SegmentedControl } from '../settings/controls'
import { SectionLabel, WorkspaceChip, type WorkViewContext } from './shared'

const headClass = 'nd-label px-3 py-2 text-left font-normal text-text-secondary'
const cellClass = 'px-3 py-2.5 align-top text-sm text-text-secondary'
/** Columns left out when the area is narrow. */
const wideOnly = 'hidden @4xl:table-cell'

function HistoryRow({ context, work }: { context: WorkViewContext; work: Work }): React.ReactElement {
  const { t } = useTranslation()
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  const toReview = context.snapshot.decisions
    .filter((decision) => decision.workId === work.id && decision.state === 'to-review').length

  return (
    // The click of the title button, mouse or keyboard, bubbles up to the row.
    <tr className="cursor-pointer border-b border-border hover:bg-hover-bg" onClick={() => context.openWork(work.id)}>
      <td className={cellClass}>
        <button
          type="button"
          className="max-w-full break-words text-left text-base text-text-display focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {work.title}
        </button>
        {work.objective !== work.title && <p className="line-clamp-1 break-words">{work.objective}</p>}
      </td>
      <td className={cellClass}>
        {work.phase === 'done'
          ? <span className="text-success">{t('work.list.closed')}</span>
          : (
            <>
              <span>{t('work.status.discarded')}</span>
              <p className="line-clamp-2 break-words" title={work.discardReason}>{work.discardReason}</p>
            </>
          )}
      </td>
      <td className={`${cellClass} ${wideOnly} tabular-nums`}>
        {tasks.length === 0
          ? t('work.none')
          : t('work.list.progress', { done: tasks.filter((task) => task.stage === 'done').length, total: tasks.length })}
      </td>
      <td className={`${cellClass} tabular-nums`}>
        {toReview === 0 ? t('work.none') : <span className="text-warning">{toReview}</span>}
      </td>
      <td className={`${cellClass} ${wideOnly}`}>
        <div className="flex flex-wrap gap-1">
          {work.workspaceIds.map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
        </div>
      </td>
      <td className={`${cellClass} tabular-nums`}>{formatWorkTime(work.updatedAt)}</td>
    </tr>
  )
}

/** Done and discarded works as a table that can be searched. */
export function WorkHistory({ context, works }: {
  context: WorkViewContext
  works: readonly Work[]
}): React.ReactElement {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<FinishedResultFilter>('all')
  const rows = filterFinishedWorks(context.snapshot, works, { query, result })
  const done = works.filter((work) => work.phase === 'done').length
  const searchLabel = t('work.list.searchLabel')

  return (
    <section aria-label={t('work.list.historyLabel')} className="flex w-full max-w-[80rem] shrink-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SectionLabel>{t('work.list.historyTitle')}</SectionLabel>
        <SegmentedControl
          ariaLabel={t('work.list.resultFilter')}
          value={result}
          options={[
            { value: 'all', label: t('work.list.filterAll', { count: works.length }) },
            { value: 'done', label: t('work.list.filterDone', { count: done }) },
            { value: 'discarded', label: t('work.list.filterDiscarded', { count: works.length - done }) },
          ]}
          onChange={setResult}
        />
        <label className="relative ml-auto block w-72 max-w-full">
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-disabled" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !query) return
              event.preventDefault()
              event.stopPropagation()
              setQuery('')
            }}
            placeholder={searchLabel}
            aria-label={searchLabel}
            className="w-full rounded-full border border-border-visible bg-bg-primary py-2 pl-9 pr-3 text-sm text-text-display outline-hidden placeholder:text-text-disabled focus:border-text-secondary"
          />
        </label>
      </div>

      {rows.length === 0 ? (
        <p className="py-2 text-base text-text-secondary">{t('work.list.noResults')}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={headClass}>{t('work.list.columnWork')}</th>
              <th scope="col" className={`${headClass} w-44`}>{t('work.list.columnResult')}</th>
              <th scope="col" className={`${headClass} ${wideOnly} w-32`}>{t('work.list.columnTasks')}</th>
              <th scope="col" className={`${headClass} w-32`}>{t('work.list.columnToReview')}</th>
              <th scope="col" className={`${headClass} ${wideOnly} w-48`}>{t('work.list.columnWorkspaces')}</th>
              <th scope="col" className={`${headClass} w-36`}>{t('work.list.columnFinished')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((work) => <HistoryRow key={work.id} context={context} work={work} />)}
          </tbody>
        </table>
      )}
    </section>
  )
}
