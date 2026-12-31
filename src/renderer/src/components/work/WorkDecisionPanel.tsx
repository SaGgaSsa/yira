import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WORK_LIMITS, type Work, type WorkDecision, type WorkNotDone } from '@shared/work'
import { decisionFollowUp, entryWorkspaceIds, formatWorkTime, taskStatus } from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { ChangeDecisionForm, CreateWorkButton, useApplyDecision } from './entries'
import { SectionLabel, WorkspaceChip, workButtonClass, workFieldClass, workToneClass, type WorkViewContext } from './shared'

const linkClass = 'text-left underline decoration-border-visible underline-offset-4 hover:decoration-text-primary focus-visible:outline-2 focus-visible:outline-accent'

function TextSection({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <section className="flex flex-col gap-1">
      <SectionLabel>{label}</SectionLabel>
      <p className="whitespace-pre-wrap break-words text-base text-text-primary">{children}</p>
    </section>
  )
}

/** Work, task, stage and time an entry comes from, with a way to get there. */
function EntrySource({ context, entry }: {
  context: WorkViewContext
  entry: WorkDecision | WorkNotDone
}): React.ReactElement {
  const { t } = useTranslation()
  const work = context.snapshot.works.find((candidate) => candidate.id === entry.workId)
  const task = context.snapshot.tasks.find((candidate) => candidate.id === entry.taskId)
  const status = task && taskStatus(task, context.snapshot, context.sessions)
  const row = (label: string, value: React.ReactNode) => (
    <>
      <dt className="text-text-secondary">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-2 break-words text-text-primary">{value}</dd>
    </>
  )
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 border-t border-border pt-4 text-sm">
      {work && row(t('work.decisions.work'), (
        <button type="button" className={linkClass} onClick={() => context.openWork(work.id)}>{work.title}</button>
      ))}
      {task && status && row(t('work.decisions.task'), (
        <>
          <button type="button" className={linkClass} onClick={() => context.openWork(task.workId, { taskId: task.id })}>
            {task.id}: {task.title}
          </button>
          <span className={workToneClass[status.tone]}>
            {t(`work.status.${status.key}`, { count: status.count, tasks: status.tasks })}
          </span>
        </>
      ))}
      {row(t('work.detail.workspaces'), entryWorkspaceIds(context.snapshot, entry).map((id) => (
        <WorkspaceChip key={id} name={context.workspaceName(id)} />
      )))}
      {row(t('work.decisions.stage'), t(`work.stages.${entry.stage}`))}
      {row(t('work.decisions.date'), formatWorkTime(entry.createdAt))}
    </dl>
  )
}

export function DecisionDetail({ context, decision, changing, onChanging, onAgree, onSelect }: {
  context: WorkViewContext
  decision: WorkDecision
  changing: boolean
  onChanging: (changing: boolean) => void
  onAgree: () => void
  onSelect: (decisionId: string) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const apply = useApplyDecision(context)
  const { decisions } = context.snapshot
  const previous = decisions.find((candidate) => candidate.replacedBy === decision.id)
  const next = decisions.find((candidate) => candidate.id === decision.replacedBy)
  // A change that was only recorded can still be put into practice later.
  const followUp = previous && decision.state !== 'replaced' ? decisionFollowUp(context.snapshot, decision) : null

  return (
    <>
      <div className="flex flex-col gap-1">
        <p className={`text-sm ${decision.state === 'to-review' ? 'text-warning' : 'text-text-secondary'}`}>
          {t(`work.decisions.${decision.author === 'agent' ? 'byAgent' : 'byYou'}`)}
          {(decision.author === 'agent' || decision.state === 'replaced') && ` · ${t(`work.decisions.state.${decision.state}`)}`}
        </p>
        <h2 className="whitespace-pre-wrap break-words text-base font-semibold text-text-display">{decision.what}</h2>
      </div>
      {decision.state !== 'replaced' && !changing && (
        <div className="flex flex-wrap gap-2">
          {decision.state === 'to-review' && (
            <button type="button" className={workButtonClass.primary} onClick={onAgree}>{t('work.decisions.agree')}</button>
          )}
          <button type="button" className={workButtonClass.secondary} onClick={() => onChanging(true)}>{t('work.change')}</button>
          {previous && followUp && (
            <button type="button" className={workButtonClass.secondary} onClick={() => apply(previous, decision)}>
              {t(followUp.kind === 'task' ? 'work.decisions.createTask' : 'work.decisions.createWork')}
            </button>
          )}
        </div>
      )}
      {changing && (
        <ChangeDecisionForm
          key={decision.id}
          context={context}
          decision={decision}
          onClose={() => onChanging(false)}
          onChanged={(changed) => onSelect(changed.id)}
        />
      )}
      {decision.why && <TextSection label={t('work.decisions.why')}>{decision.why}</TextSection>}
      {decision.ifWrong && <TextSection label={t('work.decisions.ifWrong')}>{decision.ifWrong}</TextSection>}
      {([['replaces', previous], ['replacedBy', next]] as const).map(([label, other]) => other && (
        <section key={label} className="flex flex-col items-start gap-1 text-base text-text-primary">
          <SectionLabel>{t(`work.decisions.${label}`)}</SectionLabel>
          <button type="button" className={`${linkClass} max-w-full break-words`} onClick={() => onSelect(other.id)}>{other.what}</button>
        </section>
      ))}
      <EntrySource context={context} entry={decision} />
    </>
  )
}

export function NotDoneDetail({ context, entry }: {
  context: WorkViewContext
  entry: WorkNotDone
}): React.ReactElement {
  const { t } = useTranslation()
  return (
    <>
      <h2 className="whitespace-pre-wrap break-words text-base font-semibold text-text-display">{entry.what}</h2>
      <div className="flex"><CreateWorkButton context={context} entry={entry} primary /></div>
      <TextSection label={t('work.decisions.reason')}>{entry.reason}</TextSection>
      <TextSection label={t('work.decisions.resumeWhen')}>{entry.resumeWhen}</TextSection>
      <EntrySource context={context} entry={entry} />
    </>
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
    <form aria-label={t('work.decisions.record')} className="flex flex-col gap-4" onSubmit={(event) => { void submit(event) }}>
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
        <textarea className={workFieldClass} rows={3} maxLength={WORK_LIMITS.text} value={what} onChange={(event) => setWhat(event.target.value)} />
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
