import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Work, WorkDecision, WorkNotDone } from '@shared/work'
import { entryWorkspaceIds, filterEntries, formatWorkTime, isWorkActive, worksInWorkspace, type WorkFilters } from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { CreateWorkButton, DecisionActions } from './entries'
import { WorkspaceChip, workButtonClass, workFieldClass, type WorkViewContext } from './shared'

/** Task or work, workspaces, stage and time of a decision or a discard. */
function EntryMeta({ context, entry }: {
  context: WorkViewContext
  entry: WorkDecision | WorkNotDone
}): React.ReactElement {
  const { t } = useTranslation()
  const work = context.snapshot.works.find((candidate) => candidate.id === entry.workId)
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
      {entry.taskId ? <span className="tabular-nums">{entry.taskId}</span> : <span className="min-w-0 break-words">{work?.title}</span>}
      {entryWorkspaceIds(context.snapshot, entry).map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
      <span>{t(`work.stages.${entry.stage}`)}, {formatWorkTime(entry.createdAt)}</span>
    </div>
  )
}

function DecisionItem({ context, decision }: {
  context: WorkViewContext
  decision: WorkDecision
}): React.ReactElement {
  const { t } = useTranslation()
  return (
    <li className="flex flex-wrap items-start gap-3 border-t border-border py-3">
      <div className="min-w-0 flex-[1_1_280px]">
        <h3 className={`break-words text-sm font-semibold ${decision.state === 'replaced' ? 'text-text-secondary line-through' : 'text-text-display'}`}>
          {decision.what}
        </h3>
        <p className="break-words text-xs text-text-secondary">
          {decision.why}
          {decision.ifWrong && `${decision.why ? ' · ' : ''}${t('work.decisions.ifWrong', { cost: decision.ifWrong })}`}
        </p>
        <EntryMeta context={context} entry={decision} />
      </div>
      {decision.state === 'replaced'
        ? <span className="text-xs text-text-secondary">{t('work.decisions.replaced')}</span>
        : <DecisionActions context={context} decision={decision} />}
    </li>
  )
}

/** A decision the user writes down by hand. */
function RecordDecision({ context, works, initialWorkId, onClose }: {
  context: WorkViewContext
  works: readonly Work[]
  initialWorkId: string
  onClose: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const [choice, setChoice] = useState(initialWorkId)
  const [what, setWhat] = useState('')
  const [why, setWhy] = useState('')
  const workId = works.some((work) => work.id === choice) ? choice : works[0]?.id ?? ''
  const complete = Boolean(workId && what.trim() && why.trim())

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!complete) return
    const input = { what: what.trim(), why: why.trim() }
    if (await context.run(() => context.api.recordUserDecision(workId, input))) onClose()
  }

  return (
    <form
      aria-label={t('work.decisions.record')}
      className="flex shrink-0 flex-col gap-3 rounded-lg border border-border-visible bg-bg-secondary p-4"
      onSubmit={(event) => { void submit(event) }}
    >
      <p className="text-xs text-text-secondary">{t('work.decisions.recordHint')}</p>
      <div className="flex flex-col items-start gap-1 text-xs text-text-secondary">
        <span aria-hidden="true">{t('work.decisions.work')}</span>
        <SelectMenu
          ariaLabel={t('work.decisions.work')}
          value={workId}
          options={works.map((work) => ({ value: work.id, label: work.title }))}
          onChange={setChoice}
        />
      </div>
      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        {t('work.decisions.what')}
        <input className={workFieldClass} value={what} onChange={(event) => setWhat(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        {t('work.decisions.why')}
        <input className={workFieldClass} value={why} onChange={(event) => setWhy(event.target.value)} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" className={workButtonClass.secondary} onClick={onClose}>{t('work.decisions.cancel')}</button>
        <button type="submit" className={workButtonClass.primary} disabled={!complete}>{t('work.save')}</button>
      </div>
    </form>
  )
}

export function WorkDecisions({ context, filters }: {
  context: WorkViewContext
  filters: WorkFilters
}): React.ReactElement {
  const { t } = useTranslation()
  const [recording, setRecording] = useState(false)
  const decisions = filterEntries(context.snapshot, context.snapshot.decisions, filters)
  const toReview = decisions.filter((decision) => decision.author === 'agent' && decision.state === 'to-review')
  const mine = decisions.filter((decision) => decision.author === 'user' && decision.state !== 'replaced')
  const history = decisions.filter((decision) => !toReview.includes(decision) && !mine.includes(decision))
  const notDone = filterEntries(context.snapshot, context.snapshot.notDone, filters)
  // A finished work takes no more decisions.
  const openWorks = worksInWorkspace(context.snapshot.works, filters.workspaceId).filter(isWorkActive)

  const agreeAll = () => context.run(async () => {
    for (const decision of toReview) await context.api.acceptDecision(decision.id)
  })

  const section = (title: string, list: readonly WorkDecision[], emptyText: string, action?: React.ReactNode) => (
    <section className="shrink-0">
      <div className="flex flex-wrap items-baseline gap-2 pb-2">
        <h2 className="text-sm font-semibold text-text-display">{title}</h2>
        <span className="tabular-nums text-xs text-text-secondary">{list.length}</span>
        <span className="flex-1" />
        {action}
      </div>
      {list.length === 0
        ? <p className="border-t border-border py-3 text-sm text-text-secondary">{emptyText}</p>
        : <ul>{list.map((decision) => <DecisionItem key={decision.id} context={context} decision={decision} />)}</ul>}
    </section>
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto @3xl:grid @3xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] @3xl:overflow-hidden">
      <div className="flex min-w-0 flex-col gap-6 px-6 py-5 @3xl:overflow-y-auto">
        {section(t('work.decisions.toReview'), toReview, t('work.decisions.noneToReview'), toReview.length > 0 && (
          <button type="button" className={workButtonClass.small} onClick={() => { void agreeAll() }}>
            {t('work.decisions.agreeAll')}
          </button>
        ))}
        {section(t('work.decisions.mine'), mine, t('work.decisions.noneMine'), openWorks.length === 0
          ? <span className="text-xs text-text-secondary">{t('work.decisions.recordNoWorks')}</span>
          : !recording && (
            <button type="button" className={workButtonClass.secondary} onClick={() => setRecording(true)}>
              {t('work.decisions.record')}
            </button>
          ))}
        {recording && openWorks.length > 0 && <RecordDecision context={context} works={openWorks} initialWorkId={filters.workId} onClose={() => setRecording(false)} />}
        {history.length > 0 && (
          <details className="shrink-0">
            <summary className="cursor-pointer text-sm text-text-secondary">
              {t('work.decisions.history')} ({history.length})
            </summary>
            <ul className="mt-2">
              {history.map((decision) => <DecisionItem key={decision.id} context={context} decision={decision} />)}
            </ul>
          </details>
        )}
      </div>
      <section className="border-t border-border bg-bg-secondary px-6 py-5 @3xl:overflow-y-auto @3xl:border-l @3xl:border-t-0">
        <div className="flex items-baseline gap-2 pb-2">
          <h2 className="text-sm font-semibold text-text-display">{t('work.decisions.notDone')}</h2>
          <span className="tabular-nums text-xs text-text-secondary">{notDone.length}</span>
        </div>
        {notDone.length === 0 && <p className="border-t border-border py-3 text-sm text-text-secondary">{t('work.decisions.noNotDone')}</p>}
        <ul>
          {notDone.map((entry) => (
            <li key={entry.id} className="border-t border-border py-3">
              <h3 className="break-words text-sm font-semibold text-text-display">{entry.what}</h3>
              <p className="break-words text-xs text-text-secondary">{t('work.decisions.reason', { reason: entry.reason })}</p>
              <p className="break-words text-xs text-text-secondary">{t('work.decisions.resumeWhen', { when: entry.resumeWhen })}</p>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <EntryMeta context={context} entry={entry} />
                <CreateWorkButton context={context} entry={entry} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
