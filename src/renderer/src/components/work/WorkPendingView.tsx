import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { decisionBefore } from '@shared/work'
import { entryWorkspaceIds } from '@shared/workEarlier'
import {
  includeOf,
  isWorkActive,
  pendingStatus,
  type PendingEntry,
  type PendingShown,
} from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { IncludedIn, usePendingDraft } from './entries'
import { EntrySource, workButtonClass, type WorkViewContext } from './shared'
import { Card, Field, useCardList, type CardSelection } from './WorkDecisionCards'

function PendingCard({ context, item, checked, onCheck, onDismiss, onRestore, onTakeOut, ...selection }: CardSelection & {
  context: WorkViewContext
  item: PendingEntry
  /** Absent when the entry cannot be selected. */
  checked?: boolean
  onCheck: (checked: boolean) => void
  onDismiss: () => void
  onRestore: () => void
  onTakeOut: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const { kind, entry } = item
  const status = pendingStatus(context.snapshot, entry)
  const include = includeOf(context.snapshot, entry.id)
  const before = kind === 'changed' ? decisionBefore(context.snapshot, entry) : undefined

  return (
    <Card id={entry.id} checked={checked} {...selection}>
      <div className="flex items-start gap-4">
        {checked !== undefined && (
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label={entry.what}
            checked={checked}
            onChange={(event) => onCheck(event.target.checked)}
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <h2 className={`whitespace-pre-wrap break-words text-base font-semibold ${status === 'pending' ? 'text-text-display' : 'text-text-secondary'}`}>
            {entry.what}
          </h2>
          {kind === 'changed' ? (
            before
              ? <Field label={t('work.backlog.before')}>{before.what}</Field>
              : <Field label={t('work.decisions.why')}>{item.entry.why}</Field>
          ) : (
            <>
              {item.entry.reason && <Field label={t('work.decisions.reason')}>{item.entry.reason}</Field>}
              {item.entry.resumeWhen && <Field label={t('work.decisions.resumeWhen')}>{item.entry.resumeWhen}</Field>}
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <EntrySource context={context} entry={entry} hideStage>
              <span className={kind === 'changed' ? 'text-accent' : 'text-text-primary'}>{t(`work.backlog.kind.${kind}`)}</span>
            </EntrySource>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {include && <IncludedIn context={context} include={include} />}
              {status === 'in-work' && (
                <button type="button" className={workButtonClass.secondary} onClick={onTakeOut}>{t('work.backlog.takeOut')}</button>
              )}
              {status === 'pending' && (
                <button type="button" className={workButtonClass.secondary} onClick={onDismiss}>{t('work.decisions.dismiss')}</button>
              )}
              {status === 'dismissed' && (
                <button type="button" className={workButtonClass.secondary} onClick={onRestore}>{t('work.decisions.restore')}</button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Card>
  )
}

/** Changed decisions and things left out, several of which go to one work. */
export function WorkPendingView({ context, items, freeIds, shown, onShowAll, emptyText }: {
  context: WorkViewContext
  /** What the list shows, filtered and searched. */
  items: readonly PendingEntry[]
  /** Ids of everything pending. */
  freeIds: readonly string[]
  shown: PendingShown
  onShowAll: () => void
  emptyText: string
}): React.ReactElement {
  const { t } = useTranslation()
  const draft = usePendingDraft(context)
  const list = useCardList(items.map((item) => item.entry))
  const [checked, setChecked] = useState<readonly string[]>([])
  const pendingRestore = useRef('')

  const selectable = shown === 'all' || shown === 'changed' || shown === 'left-out'
  // What a filter hides does not count as selected.
  const selected = selectable ? items.map((item) => item.entry).filter((entry) => checked.includes(entry.id)) : []
  const workspaceNames = (selected.length > 0 ? draft(selected).workspaceIds : []).map(context.workspaceName)
  // Only works that can have a task where each entry belongs.
  const targetWorks = context.snapshot.works.filter((work) => isWorkActive(work) && selected.every((entry) => (
    entryWorkspaceIds(context.snapshot, entry).some((id) => work.workspaceIds.includes(id))
  )))

  useEffect(() => {
    // A restored entry is pending again once the new snapshot arrives; the focus follows it there.
    const id = pendingRestore.current
    if (!freeIds.includes(id)) return
    pendingRestore.current = ''
    onShowAll()
    list.focusCard(id)
  })

  const uncheck = (id: string) => setChecked((current) => current.filter((candidate) => candidate !== id))
  /** Runs an action that takes the card out of the list. */
  const remove = async (id: string, action: () => Promise<unknown>) => {
    if (!await context.run(action)) return
    uncheck(id)
    list.focusNeighbour(id)
  }
  const restore = async (id: string) => {
    pendingRestore.current = id
    if (!await context.run(() => context.api.restorePending(id))) pendingRestore.current = ''
  }
  const addToWork = async (workId: string) => {
    const ids = selected.map((entry) => entry.id)
    if (!await context.run(() => context.api.includePending(workId, ids))) return
    setChecked([])
    context.openWork(workId)
  }

  return (
    <>
      {items.length === 0 ? (
        <p className="py-6 text-base text-text-secondary">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-3.5" onKeyDown={list.handleKeys}>
          {items.map((item) => {
            const { id } = item.entry
            return (
              <PendingCard
                key={id}
                context={context}
                item={item}
                checked={selectable ? checked.includes(id) : undefined}
                onCheck={(value) => {
                  if (value) setChecked((current) => [...current, id])
                  else uncheck(id)
                }}
                onDismiss={() => { void remove(id, () => context.api.dismissPending(id)) }}
                onTakeOut={() => { void remove(id, () => context.api.releasePending(id)) }}
                onRestore={() => { void restore(id) }}
                {...list.selection(id)}
              />
            )
          })}
        </ul>
      )}
      {selected.length > 0 && (
        <div className="sticky bottom-0 z-10 mt-auto bg-bg-primary py-4">
          <section aria-label={t('work.backlog.selectionLabel')} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border-visible bg-bg-tertiary px-6 py-4">
            <span className="text-base font-semibold text-text-display">{t('work.backlog.selected', { count: selected.length })}</span>
            <span className="min-w-0 break-words text-sm text-text-secondary">
              {t('work.backlog.inWorkspaces', { workspaces: new Intl.ListFormat('en').format(workspaceNames) })}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button type="button" className={workButtonClass.secondary} onClick={() => setChecked([])}>{t('work.backlog.clear')}</button>
              {targetWorks.length > 0 && (
                <SelectMenu
                  ariaLabel={t('work.backlog.addToWork')}
                  placeholder={t('work.backlog.addToWork')}
                  className="max-w-60"
                  value=""
                  options={targetWorks.map((work) => ({ value: work.id, label: work.title }))}
                  onChange={(workId) => { void addToWork(workId) }}
                />
              )}
              <button type="button" className={workButtonClass.primary} onClick={() => context.createWorkFrom(draft(selected))}>
                {t('work.decisions.createWork')}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
