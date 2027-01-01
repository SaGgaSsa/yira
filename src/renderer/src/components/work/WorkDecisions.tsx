import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkDecision } from '@shared/work'
import {
  changedAndLeftOut,
  filterEntries,
  filterPending,
  isWorkActive,
  searchEntries,
  showPending,
  worksInWorkspace,
  type PendingShown,
  type WorkFilters,
} from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { SegmentedControl } from '../settings/controls'
import { workButtonClass, type WorkViewContext } from './shared'
import { DecisionCard, RecordDecision, useCardList } from './WorkDecisionCards'
import { agreeWith } from './WorkEarlierEntry'
import { WorkPendingView } from './WorkPendingView'
import { WorkSearchField } from './WorkSearchField'

type DecisionsView = 'review' | 'all' | 'pending'

const PENDING_SHOWN: readonly PendingShown[] = ['all', 'changed', 'left-out', 'in-work', 'done', 'dismissed']

/** Decisions and pending entries as a column of cards, each read and handled in place. */
export function WorkDecisions({ context, filters }: {
  context: WorkViewContext
  filters: WorkFilters
}): React.ReactElement {
  const { t } = useTranslation()
  const { snapshot } = context
  const decisions = filterEntries(snapshot, snapshot.decisions, filters)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  const toReview = decisions.filter((decision) => decision.state === 'to-review')
  const entries = changedAndLeftOut(snapshot).filter(({ entry }) => filterEntries(snapshot, [entry], filters).length > 0)
  const free = showPending(snapshot, entries, 'all')
  // A finished work takes no more decisions.
  const openWorks = worksInWorkspace(snapshot.works, filters.workspaceId).filter(isWorkActive)

  const [view, setView] = useState<DecisionsView>(toReview.length > 0 ? 'review' : 'all')
  const [shown, setShown] = useState<PendingShown>('all')
  const [query, setQuery] = useState('')
  const [changingIds, setChangingIds] = useState<readonly string[]>([])
  const [recording, setRecording] = useState(false)
  const [replacingIds, setReplacingIds] = useState<readonly string[]>([])

  const listed = searchEntries(snapshot, view === 'review' ? toReview : decisions, query)
  const list = useCardList(listed)
  const selected = listed.find((decision) => decision.id === list.selectedId)
  const searching = query.trim() !== ''
  // One that goes against something earlier is not agreed with unseen.
  const agreeable = listed.filter((decision) => decision.link?.relation !== 'against')

  const show = (next: DecisionsView) => {
    setView(next)
    setShown('all')
    list.reset()
    setChangingIds([])
    setRecording(false)
  }
  /** From a card: the other decision may not be in the current list. */
  const openDecision = (id: string) => {
    setView('all')
    setQuery('')
    setRecording(false)
    list.focusCard(id)
  }
  const setChanging = (id: string, changing: boolean) => {
    setChangingIds((current) => {
      const others = current.filter((candidate) => candidate !== id)
      return changing ? [...others, id] : others
    })
    if (!changing) list.focusCard(id)
  }
  const setReplacing = (id: string, replacing: boolean) => {
    setReplacingIds((current) => {
      const others = current.filter((candidate) => candidate !== id)
      return replacing ? [...others, id] : others
    })
  }
  const agree = async (target: WorkDecision) => {
    if (!await context.run(() => agreeWith(context, target, replacingIds.includes(target.id)))) return
    // In the full list the card stays; only the button that had the focus goes away.
    if (view === 'review') list.focusNeighbour(target.id)
    else list.focusNow(target.id)
  }
  const agreeAll = () => context.run(async () => {
    for (const target of agreeable) await context.api.acceptDecision(target.id)
  })

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!selected) return
    const changing = changingIds.includes(selected.id)
    list.handleKeys(event, {
      a: selected.state === 'to-review' && !changing ? () => { void agree(selected) } : undefined,
      c: selected.state !== 'replaced' ? () => setChanging(selected.id, true) : undefined,
    })
  }

  const emptyText = () => {
    if (searching) return t('work.noResults')
    if (view !== 'pending') return t(view === 'review' ? 'work.decisions.noneToReview' : 'work.decisions.none')
    return t(shown === 'all' ? 'work.backlog.noPending' : 'work.backlog.noneShown')
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[61rem] flex-col px-6 pb-6">
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 bg-bg-primary py-4">
          <SegmentedControl
            ariaLabel={t('work.decisions.viewLabel')}
            value={view}
            options={[
              { value: 'review', label: t('work.decisions.viewReview', { count: toReview.length }) },
              { value: 'all', label: t('work.decisions.viewAll', { count: decisions.length }) },
              { value: 'pending', label: t('work.decisions.viewPending', { count: free.length }) },
            ]}
            onChange={show}
          />
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <WorkSearchField
              className="w-56"
              label={t(view === 'pending' ? 'work.backlog.search' : 'work.decisions.search')}
              value={query}
              onChange={setQuery}
            />
            {view === 'review' && listed.length > 1 && agreeable.length > 0 && (
              <button type="button" className={workButtonClass.secondary} onClick={() => { void agreeAll() }}>
                {agreeable.length === listed.length
                  ? t('work.decisions.agreeAll')
                  : t('work.decisions.agreeSome', { count: agreeable.length })}
              </button>
            )}
            {view === 'pending' ? (
              <SelectMenu
                ariaLabel={t('work.backlog.shownLabel')}
                value={shown}
                options={PENDING_SHOWN.map((value) => ({
                  value,
                  label: t(`work.backlog.shown.${value}`, { count: showPending(snapshot, entries, value).length }),
                }))}
                onChange={setShown}
              />
            ) : openWorks.length === 0
              ? <span className="text-sm text-text-secondary">{t('work.decisions.recordNoWorks')}</span>
              : (
                <button type="button" className={workButtonClass.secondary} aria-pressed={recording} onClick={() => setRecording(true)}>
                  {t('work.decisions.record')}
                </button>
              )}
          </div>
        </div>

        {recording && openWorks.length > 0 && (
          <RecordDecision context={context} works={openWorks} initialWorkId={filters.workId} onClose={() => setRecording(false)} />
        )}

        {view === 'pending' ? (
          <WorkPendingView
            context={context}
            items={filterPending(snapshot, showPending(snapshot, entries, shown), { query })}
            freeIds={free.map(({ entry }) => entry.id)}
            shown={shown}
            onShowAll={() => setShown('all')}
            emptyText={emptyText()}
          />
        ) : listed.length === 0 ? (
          <p className="py-6 text-base text-text-secondary">{emptyText()}</p>
        ) : (
          <ul className="flex flex-col gap-3.5" onKeyDown={handleKeyDown}>
            {listed.map((row) => (
              <DecisionCard
                key={row.id}
                context={context}
                decision={row}
                showState={view === 'all'}
                changing={changingIds.includes(row.id)}
                replacing={replacingIds.includes(row.id)}
                onChanging={(changing) => setChanging(row.id, changing)}
                onReplacing={(replacing) => setReplacing(row.id, replacing)}
                onAgree={() => { void agree(row) }}
                onOpen={openDecision}
                {...list.selection(row.id)}
              />
            ))}
          </ul>
        )}
        {view === 'review' && listed.length > 0 && <p className="pt-3 text-sm text-text-secondary">{t('work.decisions.keys')}</p>}
      </div>
    </div>
  )
}
