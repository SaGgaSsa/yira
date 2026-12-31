import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WORK_LIMITS, type WorkDecision, type WorkNotDone } from '@shared/work'
import { decisionFollowUp, entryWorkspaceIds } from '@/utils/workView'
import { workButtonClass, workFieldClass, type WorkViewContext } from './shared'

/** Opens the form of the task or work that puts a changed decision into practice. */
export function useApplyDecision(context: WorkViewContext): (
  before: WorkDecision,
  now: { what: string; why: string },
) => void {
  const { t } = useTranslation()
  return (before, now) => {
    const work = context.snapshot.works.find((candidate) => candidate.id === before.workId)
    if (!work) return
    const workspaceIds = entryWorkspaceIds(context.snapshot, before)
    const title = now.what.slice(0, WORK_LIMITS.title)
    const description = t('work.decisions.applyText', { work: work.title, before: before.what, now: now.what, why: now.why })
      .slice(0, WORK_LIMITS.text)
    if (decisionFollowUp(context.snapshot, before)?.kind === 'task') {
      context.openWork(work.id, { newTask: { title, description, workspaceId: workspaceIds[0] } })
    } else {
      context.createWorkFrom({ title, objective: description, workspaceIds })
    }
  }
}

/** Puts the user's decision in place of another one, and says what happens with what is already done. */
export function ChangeDecisionForm({ context, decision, onClose, onChanged }: {
  context: WorkViewContext
  decision: WorkDecision
  onClose: () => void
  onChanged?: (decision: WorkDecision) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const apply = useApplyDecision(context)
  const followUp = decisionFollowUp(context.snapshot, decision)
  const [what, setWhat] = useState('')
  const [why, setWhy] = useState('')
  const [creates, setCreates] = useState(followUp?.suggested ?? false)
  const [saving, setSaving] = useState(false)
  const complete = Boolean(what.trim() && why.trim())
  const creating = followUp !== null && creates

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!complete || saving) return
    const input = { what: what.trim(), why: why.trim() }
    let saved: WorkDecision | undefined
    setSaving(true)
    const changed = await context.run(async () => { saved = await context.api.replaceDecision(decision.id, input) })
    setSaving(false)
    if (!changed) return
    onClose()
    if (creating) apply(decision, input)
    else if (saved) onChanged?.(saved)
  }

  return (
    <form
      aria-label={t('work.prompt.replaceTitle')}
      className="flex min-w-0 basis-full flex-col gap-3 rounded-lg border border-border-visible bg-bg-primary p-4"
      onSubmit={(event) => { void submit(event) }}
    >
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.decisions.newWhat')}
        <textarea autoFocus className={workFieldClass} rows={3} maxLength={WORK_LIMITS.text} value={what} onChange={(event) => setWhat(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.decisions.why')}
        <textarea className={workFieldClass} rows={2} maxLength={WORK_LIMITS.text} value={why} onChange={(event) => setWhy(event.target.value)} />
      </label>
      {followUp ? (
        <fieldset className="flex flex-col gap-2 text-base text-text-primary">
          <legend className="mb-2 text-sm text-text-secondary">
            {t(`work.decisions.${followUp.reason}`, { task: decision.taskId })}
          </legend>
          {([true, false] as const).map((option) => (
            <label key={String(option)} className="flex items-start gap-2">
              <input type="radio" className="mt-1" name={`apply-${decision.id}`} checked={creates === option} onChange={() => setCreates(option)} />
              <span>{t(option ? `work.decisions.${followUp.kind}Applies` : 'work.decisions.onlyRecord')}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="text-sm text-text-secondary">{t('work.decisions.sessionGetsIt')}</p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={workButtonClass.secondary} onClick={onClose}>{t('work.decisions.cancel')}</button>
        <button type="submit" className={workButtonClass.primary} disabled={!complete || saving}>
          {t(creating ? 'work.decisions.saveAndCreate' : 'work.save')}
        </button>
      </div>
    </form>
  )
}

/** Agree with an agent's decision, or put the user's one in its place. The form takes its own line in a wrapping row. */
export function DecisionActions({ context, decision }: {
  context: WorkViewContext
  decision: WorkDecision
}): React.ReactElement | null {
  const { t } = useTranslation()
  const [changing, setChanging] = useState(false)
  if (decision.state === 'replaced') return null
  if (changing) return <ChangeDecisionForm context={context} decision={decision} onClose={() => setChanging(false)} />

  return (
    <span className="flex shrink-0 gap-2">
      {decision.state === 'to-review' && (
        <button
          type="button"
          className={workButtonClass.small}
          onClick={() => { void context.run(() => context.api.acceptDecision(decision.id)) }}
        >
          {t('work.decisions.agree')}
        </button>
      )}
      <button type="button" className={workButtonClass.small} onClick={() => setChanging(true)}>
        {t('work.change')}
      </button>
    </span>
  )
}

export function CreateWorkButton({ context, entry, variant = 'small' }: {
  context: WorkViewContext
  entry: WorkNotDone
  variant?: 'primary' | 'secondary' | 'small'
}): React.ReactElement {
  const { t } = useTranslation()
  const create = () => context.createWorkFrom({
    title: entry.what.slice(0, WORK_LIMITS.title),
    objective: `${entry.what}\n\n${entry.reason}`,
    workspaceIds: context.snapshot.works.find((work) => work.id === entry.workId)?.workspaceIds ?? [],
  })
  return (
    <button type="button" className={workButtonClass[variant]} onClick={create}>
      {t('work.decisions.createWork')}
    </button>
  )
}
