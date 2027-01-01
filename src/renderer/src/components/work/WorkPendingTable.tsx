import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { decisionBefore } from '@shared/work'
import { entryWorkspaceIds } from '@shared/workEarlier'
import {
  filterPending,
  formatWorkTime,
  type PendingEntry,
  type PendingKind,
} from '@/utils/workView'
import { SegmentedControl } from '../settings/controls'
import { SectionLabel, WorkspaceChip, type WorkViewContext } from './shared'
import { cellClass, headClass, wideOnly } from './WorkHistory'
import { WorkSearchField } from './WorkSearchField'

function PendingRow({ context, item, checked, onToggle }: {
  context: WorkViewContext
  item: PendingEntry
  checked: boolean
  onToggle: (checked: boolean) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const { kind, entry } = item
  const inputId = `work-pending-${entry.id}`
  const task = context.snapshot.tasks.find((candidate) => candidate.id === entry.taskId)
  const work = context.snapshot.works.find((candidate) => candidate.id === entry.workId)
  const before = kind === 'changed' ? decisionBefore(context.snapshot, entry) : undefined
  const detail = kind === 'left-out'
    ? `${t('work.decisions.reason')}: ${item.entry.reason}`
    : before
      ? `${t('work.backlog.before')}: ${before.what}`
      : `${t('work.decisions.why')}: ${item.entry.why}`

  return (
    <tr className="border-b border-border last:border-b-0">
      <td className={cellClass}>
        <input
          id={inputId}
          type="checkbox"
          className="mt-1 size-4 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          checked={checked}
          onChange={(event) => onToggle(event.target.checked)}
        />
      </td>
      <td className={cellClass}>
        <label htmlFor={inputId} className="block cursor-pointer">
          <span className="block break-words text-base text-text-display">{entry.what}</span>
          <span className="line-clamp-1 break-words">{detail}</span>
        </label>
      </td>
      <td className={cellClass}>
        <span className={kind === 'changed' ? 'text-accent' : 'text-text-primary'}>{t(`work.backlog.kind.${kind}`)}</span>
      </td>
      <td className={`${cellClass} ${wideOnly} break-words`}>{task ? `${task.id}: ${task.title}` : work?.title}</td>
      <td className={cellClass}>
        <div className="flex flex-wrap gap-1">
          {entryWorkspaceIds(context.snapshot, entry).map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
        </div>
      </td>
      <td className={`${cellClass} ${wideOnly} tabular-nums`}>{formatWorkTime(entry.createdAt)}</td>
    </tr>
  )
}

/** The pending entries of the chosen workspaces, to mark the ones a work takes up. */
export function WorkPendingTable({ context, items, hasWorkspaces, checked, onToggle }: {
  context: WorkViewContext
  /** Everything that can be marked, in the order to show it. */
  items: readonly PendingEntry[]
  hasWorkspaces: boolean
  checked: readonly string[]
  onToggle: (entryId: string, checked: boolean) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const [kind, setKind] = useState<PendingKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const rows = filterPending(context.snapshot, items, { kind: kind === 'all' ? undefined : kind, query })
  const count = (value: PendingKind) => items.filter((item) => item.kind === value).length

  return (
    <section aria-label={t('work.backlog.title')} className="flex shrink-0 flex-col gap-2">
      <div>
        <SectionLabel>{t('work.backlog.title')}</SectionLabel>
        <p className="text-sm text-text-secondary">{t('work.backlog.hint')}</p>
      </div>
      {items.length === 0 ? (
        <p className="text-base text-text-secondary">
          {t(hasWorkspaces ? 'work.backlog.noneInWorkspaces' : 'work.backlog.chooseWorkspaces')}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SegmentedControl
              ariaLabel={t('work.backlog.kindFilter')}
              value={kind}
              options={[
                { value: 'all', label: t('work.backlog.filterAll', { count: items.length }) },
                { value: 'changed', label: t('work.backlog.shown.changed', { count: count('changed') }) },
                { value: 'left-out', label: t('work.backlog.shown.left-out', { count: count('left-out') }) },
              ]}
              onChange={setKind}
            />
            <span className="text-sm text-text-secondary">
              {t('work.backlog.selected', { count: items.filter((item) => checked.includes(item.entry.id)).length })}
            </span>
            <WorkSearchField className="ml-auto w-72" label={t('work.backlog.search')} value={query} onChange={setQuery} />
          </div>
          {rows.length === 0 ? (
            <p className="py-2 text-base text-text-secondary">{t('work.noResults')}</p>
          ) : (
            <div className="max-h-[26rem] overflow-y-auto rounded-lg border border-border-visible">
              <table className="w-full table-fixed border-collapse">
                <thead className="sticky top-0 bg-bg-secondary">
                  <tr className="border-b border-border">
                    <th scope="col" className={`${headClass} w-11`}><span className="sr-only">{t('work.backlog.columnSelect')}</span></th>
                    <th scope="col" className={headClass}>{t('work.backlog.title')}</th>
                    <th scope="col" className={`${headClass} w-28`}>{t('work.backlog.columnState')}</th>
                    <th scope="col" className={`${headClass} ${wideOnly} w-40`}>{t('work.backlog.columnFrom')}</th>
                    <th scope="col" className={`${headClass} w-32`}>{t('work.list.columnWorkspaces')}</th>
                    <th scope="col" className={`${headClass} ${wideOnly} w-40`}>{t('work.backlog.columnDate')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => (
                    <PendingRow
                      key={item.entry.id}
                      context={context}
                      item={item}
                      checked={checked.includes(item.entry.id)}
                      onToggle={(value) => onToggle(item.entry.id, value)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
