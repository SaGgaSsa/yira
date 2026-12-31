import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WORK_LIMITS, type Work, type WorkDecision, type WorkNotDone } from '@shared/work'
import { decisionFollowUp, entryWorkspaceIds, formatWorkTime } from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { ChangeDecisionForm, CreateWorkButton, useApplyDecision } from './entries'
import { SectionLabel, WorkspaceChip, workButtonClass, workFieldClass, type WorkViewContext } from './shared'

export const linkClass = 'text-left text-text-primary underline decoration-border-visible underline-offset-4 hover:decoration-text-primary focus-visible:outline-2 focus-visible:outline-accent'

/** How a card takes part in the selection and the roving focus of the list. */
export interface CardSelection {
  current: boolean
  cardRef: (element: HTMLLIElement | null) => void
  onCurrent: () => void
}

function Card({ id, current, cardRef, onCurrent, children }: CardSelection & {
  id: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <li
      ref={cardRef}
      data-work-entry={id}
      tabIndex={current ? 0 : -1}
      aria-current={current || undefined}
      // The scroll margin keeps the card clear of the sticky bar.
      className={`flex scroll-mt-20 flex-col gap-3.5 rounded-xl border bg-bg-secondary px-6 py-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        current ? 'border-accent' : 'border-border'
      }`}
      onFocus={onCurrent}
      onClick={onCurrent}
    >
      {children}
    </li>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <p className="whitespace-pre-wrap break-words text-base text-text-primary">
      <span className="text-text-secondary">{label}: </span>
      {children}
    </p>
  )
}

/** Task or work, workspaces, stage and time an entry comes from. */
function EntrySource({ context, entry, children }: {
  context: WorkViewContext
  entry: WorkDecision | WorkNotDone
  children?: React.ReactNode
}): React.ReactElement {
  const { t } = useTranslation()
  const work = context.snapshot.works.find((candidate) => candidate.id === entry.workId)
  const task = context.snapshot.tasks.find((candidate) => candidate.id === entry.taskId)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
      {children}
      {task ? (
        <button type="button" className={`${linkClass} min-w-0 break-words`} onClick={() => context.openWork(task.workId, { taskId: task.id })}>
          {task.id}: {task.title}
        </button>
      ) : work && (
        <button type="button" className={`${linkClass} min-w-0 break-words`} onClick={() => context.openWork(work.id)}>{work.title}</button>
      )}
      {entryWorkspaceIds(context.snapshot, entry).map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
      <span>{t(`work.stages.${entry.stage}`)}</span>
      <span className="tabular-nums">{formatWorkTime(entry.createdAt)}</span>
    </div>
  )
}

export function DecisionCard({ context, decision, showState, changing, onChanging, onAgree, onOpen, ...selection }: CardSelection & {
  context: WorkViewContext
  decision: WorkDecision
  showState: boolean
  changing: boolean
  onChanging: (changing: boolean) => void
  onAgree: () => void
  onOpen: (decisionId: string) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const apply = useApplyDecision(context)
  const { decisions } = context.snapshot
  const previous = decisions.find((candidate) => candidate.replacedBy === decision.id)
  const next = decisions.find((candidate) => candidate.id === decision.replacedBy)
  const replaced = decision.state === 'replaced'
  const toReview = decision.state === 'to-review'
  // A change that was only recorded can still be put into practice later.
  const followUp = previous && !replaced ? decisionFollowUp(context.snapshot, decision) : null
  const mainClass = selection.current ? workButtonClass.primary : workButtonClass.secondary

  return (
    <Card id={decision.id} {...selection}>
      <h2 className={`whitespace-pre-wrap break-words text-base font-semibold ${replaced ? 'text-text-secondary' : 'text-text-display'}`}>
        {decision.what}
      </h2>
      {decision.why && <Field label={t('work.decisions.why')}>{decision.why}</Field>}
      {decision.ifWrong && <Field label={t('work.decisions.ifWrong')}>{decision.ifWrong}</Field>}
      {([['replaces', previous], ['replacedBy', next]] as const).map(([label, other]) => other && (
        <Field key={label} label={t(`work.decisions.${label}`)}>
          <button
            type="button"
            className={`${linkClass} max-w-full break-words`}
            onClick={(event) => {
              // Or this card would take the selection back.
              event.stopPropagation()
              onOpen(other.id)
            }}
          >
            {other.what}
          </button>
        </Field>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <EntrySource context={context} entry={decision}>
          {showState && (
            <span className={toReview ? 'text-warning' : undefined}>
              {decision.author === 'user' && decision.state === 'accepted'
                ? t('work.decisions.byYou')
                : t(`work.decisions.state.${decision.state}`)}
            </span>
          )}
        </EntrySource>
        {!replaced && (changing ? (
          <ChangeDecisionForm
            context={context}
            decision={decision}
            onClose={() => onChanging(false)}
            onChanged={(changed) => onOpen(changed.id)}
          />
        ) : (
          <div className="ml-auto flex flex-wrap gap-2">
            {toReview && (
              <button type="button" className={mainClass} onClick={onAgree}>{t('work.decisions.agree')}</button>
            )}
            <button type="button" className={workButtonClass.secondary} onClick={() => onChanging(true)}>{t('work.change')}</button>
            {previous && followUp && (
              <button type="button" className={toReview ? workButtonClass.secondary : mainClass} onClick={() => apply(previous, decision)}>
                {t(followUp.kind === 'task' ? 'work.decisions.createTask' : 'work.decisions.createWork')}
              </button>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

export function NotDoneCard({ context, entry, onDismiss, onRestore, ...selection }: CardSelection & {
  context: WorkViewContext
  entry: WorkNotDone
  onDismiss: () => void
  onRestore: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const dismissed = entry.dismissedAt !== undefined
  return (
    <Card id={entry.id} {...selection}>
      <h2 className={`whitespace-pre-wrap break-words text-base font-semibold ${dismissed ? 'text-text-secondary' : 'text-text-display'}`}>
        {entry.what}
      </h2>
      {entry.reason && <Field label={t('work.decisions.reason')}>{entry.reason}</Field>}
      {entry.resumeWhen && <Field label={t('work.decisions.resumeWhen')}>{entry.resumeWhen}</Field>}
      <div className="flex flex-wrap items-center gap-3">
        <EntrySource context={context} entry={entry}>
          {dismissed && <span>{t('work.decisions.dismissed')}</span>}
        </EntrySource>
        <div className="ml-auto flex flex-wrap gap-2">
          {dismissed ? (
            <button type="button" className={workButtonClass.secondary} onClick={onRestore}>{t('work.decisions.restore')}</button>
          ) : (
            <>
              <button type="button" className={workButtonClass.secondary} onClick={onDismiss}>{t('work.decisions.dismiss')}</button>
              <CreateWorkButton context={context} entry={entry} variant={selection.current ? 'primary' : 'secondary'} />
            </>
          )}
        </div>
      </div>
    </Card>
  )
}

/** A decision the user writes down by hand. */
export function RecordDecision({ context, works, initialWorkId, onClose }: {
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
      className="mb-3.5 flex flex-col gap-4 rounded-xl border border-border bg-bg-secondary px-6 py-5"
      onSubmit={(event) => { void submit(event) }}
    >
      <div className="flex flex-col gap-1">
        <SectionLabel>{t('work.decisions.record')}</SectionLabel>
        <p className="text-sm text-text-secondary">{t('work.decisions.recordHint')}</p>
      </div>
      <div className="flex flex-col items-start gap-1 text-sm text-text-secondary">
        <span aria-hidden="true">{t('work.decisions.work')}</span>
        <SelectMenu
          ariaLabel={t('work.decisions.work')}
          value={workId}
          options={works.map((work) => ({ value: work.id, label: work.title }))}
          onChange={setChoice}
        />
      </div>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.decisions.what')}
        <textarea autoFocus className={workFieldClass} rows={3} maxLength={WORK_LIMITS.text} value={what} onChange={(event) => setWhat(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.decisions.why')}
        <textarea className={workFieldClass} rows={2} maxLength={WORK_LIMITS.text} value={why} onChange={(event) => setWhy(event.target.value)} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" className={workButtonClass.secondary} onClick={onClose}>{t('work.decisions.cancel')}</button>
        <button type="submit" className={workButtonClass.primary} disabled={!complete}>{t('work.save')}</button>
      </div>
    </form>
  )
}
