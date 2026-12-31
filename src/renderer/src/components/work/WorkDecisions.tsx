import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkDecision, WorkNotDone } from '@shared/work'
import { filterEntries, isWorkActive, worksInWorkspace, type WorkFilters } from '@/utils/workView'
import { SegmentedControl } from '../settings/controls'
import { workButtonClass, type WorkViewContext } from './shared'
import { DecisionCard, NotDoneCard, RecordDecision, linkClass, type CardSelection } from './WorkDecisionCards'

type DecisionsView = 'review' | 'all' | 'notDone'

/** Keys typed inside a form belong to it. */
function comesFromForm(event: React.KeyboardEvent): boolean {
  for (let node = event.target as Node | null; node && node !== event.currentTarget; node = node.parentNode) {
    if (/^(form|input|textarea|select)$/i.test((node as Element).tagName)) return true
  }
  return false
}

/** Decisions and things left undone as a column of cards, each read and handled in place. */
export function WorkDecisions({ context, filters }: {
  context: WorkViewContext
  filters: WorkFilters
}): React.ReactElement {
  const { t } = useTranslation()
  const { snapshot } = context
  const decisions = filterEntries(snapshot, snapshot.decisions, filters)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  const toReview = decisions.filter((decision) => decision.state === 'to-review')
  const leftOut = filterEntries(snapshot, snapshot.notDone, filters)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  const notDone = leftOut.filter((entry) => entry.dismissedAt === undefined)
  const dismissed = leftOut.filter((entry) => entry.dismissedAt !== undefined)
  // A finished work takes no more decisions.
  const openWorks = worksInWorkspace(snapshot.works, filters.workspaceId).filter(isWorkActive)

  const [view, setView] = useState<DecisionsView>(toReview.length > 0 ? 'review' : 'all')
  const [selectedId, setSelectedId] = useState('')
  const [changingIds, setChangingIds] = useState<readonly string[]>([])
  const [recording, setRecording] = useState(false)
  const [showDismissed, setShowDismissed] = useState(false)
  const cards = useRef(new Map<string, HTMLLIElement>())
  const pendingFocus = useRef('')
  const pendingRestore = useRef('')

  const listed = view === 'review' ? toReview : decisions
  const shownNotDone = showDismissed ? [...notDone, ...dismissed] : notDone
  const rows: readonly (WorkDecision | WorkNotDone)[] = view === 'notDone' ? shownNotDone : listed
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0]
  const decision = selected && 'state' in selected ? selected : undefined

  useEffect(() => {
    // A restored card is mounted again in the other list, so the focus waits for the new snapshot.
    if (notDone.some((entry) => entry.id === pendingRestore.current)) {
      pendingFocus.current = pendingRestore.current
      pendingRestore.current = ''
      if (dismissed.length === 0) setShowDismissed(false)
    }
    const card = cards.current.get(pendingFocus.current)
    if (!card) return
    pendingFocus.current = ''
    card.focus({ preventScroll: true })
    card.scrollIntoView?.({ block: 'nearest' })
  })

  /** The focus lands once the card is rendered, which may take a later render. */
  const focusCard = (id: string) => {
    pendingFocus.current = id
    setSelectedId(id)
  }
  const show = (next: DecisionsView) => {
    setView(next)
    setSelectedId('')
    setChangingIds([])
    setRecording(false)
    setShowDismissed(false)
  }
  /** From a card: the other decision may not be in the current list. */
  const openDecision = (id: string) => {
    setView('all')
    setRecording(false)
    setShowDismissed(false)
    focusCard(id)
  }
  const setChanging = (id: string, changing: boolean) => {
    setChangingIds((current) => {
      const others = current.filter((candidate) => candidate !== id)
      return changing ? [...others, id] : others
    })
    if (!changing) focusCard(id)
  }
  const move = (step: number) => {
    const next = rows[rows.findIndex((row) => row.id === selected?.id) + step]
    if (next) focusCard(next.id)
  }
  const agree = async (target: WorkDecision) => {
    const index = rows.findIndex((row) => row.id === target.id)
    if (!await context.run(() => context.api.acceptDecision(target.id))) return
    // In the full list the card stays; only the button that had the focus goes away.
    if (view !== 'review') {
      cards.current.get(target.id)?.focus({ preventScroll: true })
      return
    }
    const next = rows[index + 1] ?? rows[index - 1]
    if (next) focusCard(next.id)
  }
  const dismiss = async (target: WorkNotDone) => {
    const index = notDone.findIndex((entry) => entry.id === target.id)
    if (!await context.run(() => context.api.dismissNotDone(target.id))) return
    const next = notDone[index + 1] ?? notDone[index - 1]
    if (next) focusCard(next.id)
  }
  const restore = async (target: WorkNotDone) => {
    pendingRestore.current = target.id
    if (!await context.run(() => context.api.restoreNotDone(target.id))) pendingRestore.current = ''
  }
  const agreeAll = () => context.run(async () => {
    for (const target of toReview) await context.api.acceptDecision(target.id)
  })

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !selected || comesFromForm(event)) return
    const changing = changingIds.includes(selected.id)
    const actions: Record<string, (() => void) | undefined> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      a: decision?.state === 'to-review' && !changing ? () => { void agree(decision) } : undefined,
      c: decision && decision.state !== 'replaced' ? () => setChanging(decision.id, true) : undefined,
    }
    const action = actions[event.key]
    if (!action) return
    event.preventDefault()
    action()
  }

  const selection = (id: string): CardSelection => ({
    current: id === selected?.id,
    cardRef: (element) => {
      if (element) cards.current.set(id, element)
      else cards.current.delete(id)
    },
    onCurrent: () => setSelectedId(id),
  })
  const emptyText = { review: 'noneToReview', all: 'none', notDone: 'noNotDone' }[view]
  const empty = (view === 'notDone' ? notDone : listed).length === 0
  const notDoneCard = (entry: WorkNotDone) => (
    <NotDoneCard
      key={entry.id}
      context={context}
      entry={entry}
      onDismiss={() => { void dismiss(entry) }}
      onRestore={() => { void restore(entry) }}
      {...selection(entry.id)}
    />
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[61rem] flex-col px-6 pb-6">
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 bg-bg-primary py-4">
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
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {view === 'review' && toReview.length > 1 && (
              <button type="button" className={workButtonClass.secondary} onClick={() => { void agreeAll() }}>
                {t('work.decisions.agreeAll')}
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
        </div>

        {recording && openWorks.length > 0 && (
          <RecordDecision context={context} works={openWorks} initialWorkId={filters.workId} onClose={() => setRecording(false)} />
        )}

        {empty ? (
          <p className="py-6 text-base text-text-secondary">{t(`work.decisions.${emptyText}`)}</p>
        ) : (
          <ul className="flex flex-col gap-3.5" onKeyDown={handleKeyDown}>
            {view === 'notDone'
              ? notDone.map(notDoneCard)
              : listed.map((row) => (
                <DecisionCard
                  key={row.id}
                  context={context}
                  decision={row}
                  showState={view === 'all'}
                  changing={changingIds.includes(row.id)}
                  onChanging={(changing) => setChanging(row.id, changing)}
                  onAgree={() => { void agree(row) }}
                  onOpen={openDecision}
                  {...selection(row.id)}
                />
              ))}
          </ul>
        )}
        {view === 'notDone' && dismissed.length > 0 && (
          <>
            <button
              type="button"
              className={`${linkClass} self-start py-3.5 text-sm`}
              aria-expanded={showDismissed}
              onClick={() => setShowDismissed(!showDismissed)}
            >
              {showDismissed ? t('work.decisions.hideDismissed') : t('work.decisions.showDismissed', { count: dismissed.length })}
            </button>
            {showDismissed && (
              <ul className="flex flex-col gap-3.5" onKeyDown={handleKeyDown}>{dismissed.map(notDoneCard)}</ul>
            )}
          </>
        )}
        {view === 'review' && rows.length > 0 && <p className="pt-3 text-sm text-text-secondary">{t('work.decisions.keys')}</p>}
      </div>
    </div>
  )
}
