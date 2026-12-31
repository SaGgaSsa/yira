import React, { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkDecision, WorkNotDone } from '@shared/work'
import { entryWorkspaceIds, filterEntries, formatWorkTime, isWorkActive, worksInWorkspace, type WorkFilters } from '@/utils/workView'
import { SegmentedControl } from '../settings/controls'
import { workButtonClass, type WorkViewContext } from './shared'
import { DecisionDetail, NotDoneDetail, RecordDecision } from './WorkDecisionPanel'

type DecisionsView = 'review' | 'all' | 'notDone'

const headClass = 'nd-label px-3 py-2 text-left font-normal text-text-secondary'
const cellClass = 'truncate px-3 py-2.5 text-sm text-text-secondary'

/** Decisions and things left undone as a table of titles; the selected one is read and handled beside it. */
export function WorkDecisions({ context, filters }: {
  context: WorkViewContext
  filters: WorkFilters
}): React.ReactElement {
  const { t } = useTranslation()
  const { snapshot } = context
  const decisions = filterEntries(snapshot, snapshot.decisions, filters)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  const toReview = decisions.filter((decision) => decision.state === 'to-review')
  const notDone = filterEntries(snapshot, snapshot.notDone, filters)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  // A finished work takes no more decisions.
  const openWorks = worksInWorkspace(snapshot.works, filters.workspaceId).filter(isWorkActive)

  const [view, setView] = useState<DecisionsView>(toReview.length > 0 ? 'review' : 'all')
  const [selectedId, setSelectedId] = useState('')
  const [checkedIds, setCheckedIds] = useState<readonly string[]>([])
  const [changing, setChanging] = useState(false)
  const [recording, setRecording] = useState(false)
  const titles = useRef(new Map<string, HTMLButtonElement>())

  const rows: readonly (WorkDecision | WorkNotDone)[] = view === 'review' ? toReview : view === 'all' ? decisions : notDone
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0]
  const decision = selected && 'what' in selected && 'state' in selected ? selected : undefined
  const checked = toReview.filter((row) => checkedIds.includes(row.id))

  const select = (id: string) => {
    setSelectedId(id)
    setChanging(false)
    setRecording(false)
  }
  const show = (next: DecisionsView) => {
    setView(next)
    select('')
  }
  /** From the panel: the other decision may not be in the current list. */
  const openDecision = (id: string) => {
    setView('all')
    select(id)
  }
  const move = (step: number) => {
    const next = rows[rows.findIndex((row) => row.id === selected?.id) + step]
    if (!next) return
    select(next.id)
    titles.current.get(next.id)?.focus()
  }
  const agree = async (target: WorkDecision) => {
    const index = rows.findIndex((row) => row.id === target.id)
    if (!await context.run(() => context.api.acceptDecision(target.id)) || view !== 'review') return
    const next = rows[index + 1] ?? rows[index - 1]
    select(next?.id ?? '')
    if (next) titles.current.get(next.id)?.focus()
  }
  const agreeMany = async (targets: readonly WorkDecision[]) => {
    await context.run(async () => {
      for (const target of targets) await context.api.acceptDecision(target.id)
    })
    setCheckedIds([])
  }
  const toggle = (id: string) => setCheckedIds((current) => (
    current.includes(id) ? current.filter((candidate) => candidate !== id) : [...current, id]
  ))

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !selected) return
    const actions: Record<string, (() => void) | undefined> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      a: decision?.state === 'to-review' ? () => { void agree(decision) } : undefined,
      c: decision && decision.state !== 'replaced' ? () => { setRecording(false); setChanging(true) } : undefined,
      x: view === 'review' ? () => toggle(selected.id) : undefined,
    }
    const action = actions[event.key]
    if (!action) return
    event.preventDefault()
    action()
  }

  const stateOf = (row: WorkDecision) => (
    row.author === 'user' && row.state === 'accepted' ? t('work.decisions.byYou') : t(`work.decisions.state.${row.state}`)
  )
  const emptyText = { review: 'noneToReview', all: 'none', notDone: 'noNotDone' }[view]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-6 py-2">
        <SegmentedControl
          ariaLabel={t('work.decisions.viewLabel')}
          value={view}
          options={[
            { value: 'review', label: t('work.decisions.viewReview', { count: toReview.length }) },
            { value: 'all', label: t('work.decisions.viewAll', { count: decisions.length }) },
            { value: 'notDone', label: t('work.decisions.viewNotDone', { count: notDone.length }) },
          ]}
          onChange={show}
        />
        <span className="flex-1" />
        {view === 'review' && toReview.length > 1 && (
          <button
            type="button"
            className={workButtonClass.secondary}
            onClick={() => { void agreeMany(checked.length > 0 ? checked : toReview) }}
          >
            {checked.length > 0 ? t('work.decisions.agreeChecked', { count: checked.length }) : t('work.decisions.agreeAll')}
          </button>
        )}
        {openWorks.length === 0
          ? <span className="text-sm text-text-secondary">{t('work.decisions.recordNoWorks')}</span>
          : (
            <button type="button" className={workButtonClass.secondary} aria-pressed={recording} onClick={() => setRecording(true)}>
              {t('work.decisions.record')}
            </button>
          )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
        <div className={`min-w-0 overflow-y-auto px-3 pb-4 @4xl:max-h-none @4xl:flex-1 ${selected || recording ? 'max-h-1/2 shrink-0 @4xl:shrink' : 'flex-1'}`}>
          {rows.length === 0 ? (
            <p className="px-3 py-6 text-base text-text-secondary">{t(`work.decisions.${emptyText}`)}</p>
          ) : (
            <>
              <table className="w-full table-fixed border-collapse" onKeyDown={handleKeyDown}>
                <thead className="sticky top-0 z-10 bg-bg-primary">
                  <tr className="border-b border-border">
                    {view === 'review' && <th className="w-9"><span className="sr-only">{t('work.decisions.select')}</span></th>}
                    <th scope="col" className={headClass}>{t(view === 'notDone' ? 'work.decisions.notDone' : 'work.decisions.what')}</th>
                    {view === 'notDone' && <th scope="col" className={`${headClass} w-[34%]`}>{t('work.decisions.resumeWhen')}</th>}
                    {view === 'all' && <th scope="col" className={`${headClass} w-28`}>{t('work.decisions.stateLabel')}</th>}
                    <th scope="col" className={`${headClass} w-24`}>{t('work.decisions.task')}</th>
                    <th scope="col" className={`${headClass} hidden w-36 @7xl:table-cell`}>{t('work.task.workspace')}</th>
                    <th scope="col" className={`${headClass} hidden w-32 @7xl:table-cell`}>{t('work.decisions.date')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const current = row.id === selected?.id && !recording
                    const replaced = 'state' in row && row.state === 'replaced'
                    return (
                      <tr
                        key={row.id}
                        data-work-entry={row.id}
                        className={`cursor-pointer border-b border-border ${
                          current ? 'bg-accent-subtle shadow-[inset_2px_0_0_var(--accent)]' : 'hover:bg-hover-bg'
                        }`}
                        onClick={() => select(row.id)}
                      >
                        {view === 'review' && (
                          <td className="pl-3" onClick={(event) => event.stopPropagation()}>
                            <input
                              type="checkbox"
                              className="align-middle"
                              aria-label={t('work.decisions.selectOne', { what: row.what })}
                              checked={checkedIds.includes(row.id)}
                              onChange={() => toggle(row.id)}
                            />
                          </td>
                        )}
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            ref={(element) => {
                              if (element) titles.current.set(row.id, element)
                              else titles.current.delete(row.id)
                            }}
                            aria-current={current || undefined}
                            title={row.what}
                            className={`block w-full truncate text-left text-base focus-visible:outline-2 focus-visible:outline-accent ${
                              replaced ? 'text-text-secondary line-through' : 'text-text-display'
                            }`}
                          >
                            {row.what}
                          </button>
                        </td>
                        {'resumeWhen' in row && <td className={cellClass} title={row.resumeWhen}>{row.resumeWhen}</td>}
                        {view === 'all' && 'state' in row && (
                          <td className={`${cellClass} ${row.state === 'to-review' ? 'text-warning' : ''}`}>{stateOf(row)}</td>
                        )}
                        <td className={`${cellClass} tabular-nums`}>{row.taskId ?? t('work.none')}</td>
                        <td className={`${cellClass} hidden @7xl:table-cell`}>
                          {entryWorkspaceIds(snapshot, row).map(context.workspaceName).join(', ')}
                        </td>
                        <td className={`${cellClass} hidden tabular-nums @7xl:table-cell`}>{formatWorkTime(row.createdAt)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {view === 'review' && <p className="hidden px-3 pt-3 text-sm text-text-secondary @4xl:block">{t('work.decisions.keys')}</p>}
            </>
          )}
        </div>
        {(selected || recording) && (
          <section
            aria-label={t('work.decisions.detailLabel')}
            className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto border-t border-border bg-bg-secondary px-6 py-5 @4xl:max-w-[640px] @4xl:flex-none @4xl:basis-2/5 @4xl:border-l @4xl:border-t-0"
          >
            {recording && openWorks.length > 0
              ? <RecordDecision context={context} works={openWorks} initialWorkId={filters.workId} onClose={() => setRecording(false)} />
              : decision
                ? (
                  <DecisionDetail
                    context={context}
                    decision={decision}
                    changing={changing}
                    onChanging={setChanging}
                    onAgree={() => { void agree(decision) }}
                    onSelect={openDecision}
                  />
                )
                : selected && 'resumeWhen' in selected && <NotDoneDetail context={context} entry={selected} />}
          </section>
        )}
      </div>
    </div>
  )
}
