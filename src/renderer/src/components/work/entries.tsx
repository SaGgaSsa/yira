import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  WORK_LIMITS,
  appliedDecision,
  decisionBefore,
  decisionFollowUp,
  type WorkDecision,
  type WorkInclude,
  type WorkNotDone,
} from '@shared/work'
import { entryWorkspaceIds } from '@shared/workEarlier'
import { entryReason, includeOf } from '@/utils/workView'
import { linkClass, workButtonClass, workFieldClass, type NewWorkDraft, type WorkViewContext } from './shared'
import { WorkEarlierEntry, agreeWith } from './WorkEarlierEntry'

/** Title, text and workspaces of what puts a changed decision into practice. */
function useAppliedChange(context: WorkViewContext): (
  before: WorkDecision,
  now: { what: string; why: string },
) => { title: string; description: string; workspaceIds: string[] } {
  const { t } = useTranslation()
  return (before, now) => {
    const work = context.snapshot.works.find((candidate) => candidate.id === before.workId)
    return {
      title: now.what.slice(0, WORK_LIMITS.title),
      description: t('work.decisions.applyText', { work: work?.title ?? '', before: before.what, now: now.what, why: now.why })
        .slice(0, WORK_LIMITS.text),
      workspaceIds: entryWorkspaceIds(context.snapshot, before),
    }
  }
}

/** Opens the form of the task or work that puts a changed decision into practice. */
export function useApplyDecision(context: WorkViewContext): (
  before: WorkDecision,
  now: Pick<WorkDecision, 'id' | 'what' | 'why' | 'pendingAt'>,
) => void {
  const change = useAppliedChange(context)
  return (before, now) => {
    const { title, description, workspaceIds } = change(appliedDecision(context.snapshot, before), now)
    if (decisionFollowUp(context.snapshot, before)?.kind === 'task') {
      context.openWork(before.workId, {
        newTask: {
          title,
          description,
          workspaceId: workspaceIds[0],
          // A change a session may still apply is not pending.
          ...(now.pendingAt === undefined ? {} : { pendingId: now.id }),
        },
      })
    } else {
      context.createWorkFrom({ title, objective: description, workspaceIds, pendingIds: [now.id] })
    }
  }
}

/** A new work that takes up these pending entries. */
export function usePendingDraft(context: WorkViewContext): (
  entries: readonly (WorkDecision | WorkNotDone)[],
) => NewWorkDraft {
  const { t } = useTranslation()
  const change = useAppliedChange(context)
  return (entries) => {
    const pendingIds = entries.map((entry) => entry.id)
    const workspaceIds = [...new Set(entries.flatMap((entry) => entryWorkspaceIds(context.snapshot, entry)))]
    const [first] = entries
    if (entries.length > 1) return { title: '', objective: t('work.backlog.objective'), workspaceIds, pendingIds }
    const before = 'state' in first ? decisionBefore(context.snapshot, first) : undefined
    return {
      title: first.what.slice(0, WORK_LIMITS.title),
      objective: before && 'state' in first
        ? change(before, first).description
        : `${first.what}\n\n${entryReason(first)}`.slice(0, WORK_LIMITS.text),
      workspaceIds,
      pendingIds,
    }
  }
}

/** The work that has, or had, a pending entry. */
export function IncludedIn({ context, include }: {
  context: WorkViewContext
  include: WorkInclude
}): React.ReactElement | null {
  const { t } = useTranslation()
  const work = context.snapshot.works.find((candidate) => candidate.id === include.workId)
  if (!work) return null
  return (
    <button
      type="button"
      className={`${linkClass} min-w-0 break-words text-sm`}
      onClick={() => context.openWork(work.id)}
    >
      {t(include.doneAt ? 'work.backlog.doneInWork' : 'work.backlog.inWork', { work: work.title })}
    </button>
  )
}

/** What a work takes up, and how each entry is going. */
export function IncludedEntries({ context, workId }: {
  context: WorkViewContext
  workId: string
}): React.ReactElement {
  const { t } = useTranslation()
  const entries = [...context.snapshot.decisions, ...context.snapshot.notDone]
  return (
    <ul className="list-disc pl-4 text-base text-text-primary">
      {context.snapshot.includes.filter((include) => include.workId === workId).map((include) => (
        <li key={include.entryId} className="break-words">
          {entries.find((entry) => entry.id === include.entryId)?.what}
          {(include.doneAt || include.reportedBy) && (
            <span className="ml-2 text-sm text-text-secondary">
              {include.doneAt ? t('work.backlog.done') : t('work.backlog.reportedBy', { task: include.reportedBy })}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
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
  // The work that has it also gets the change.
  const include = includeOf(context.snapshot, decision.id)
  const holder = include && !include.doneAt
    ? context.snapshot.works.find((work) => work.id === include.workId)
    : undefined
  const followUp = holder ? null : decisionFollowUp(context.snapshot, decision)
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
    if (!changed || !saved) return
    onClose()
    if (creating) apply(decision, saved)
    else onChanged?.(saved)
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
        <p className="text-sm text-text-secondary">
          {holder ? t('work.decisions.workGetsIt', { work: holder.title }) : t('work.decisions.sessionGetsIt')}
        </p>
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

/** Agree with an agent's decision, or put the user's one in its place. The form and the earlier entry take their own line in a wrapping row. */
export function DecisionActions({ context, decision }: {
  context: WorkViewContext
  decision: WorkDecision
}): React.ReactElement | null {
  const { t } = useTranslation()
  const [changing, setChanging] = useState(false)
  const [replacing, setReplacing] = useState(false)
  if (decision.state === 'replaced') return null

  return (
    <>
      {changing ? <ChangeDecisionForm context={context} decision={decision} onClose={() => setChanging(false)} /> : (
        <span className="flex shrink-0 gap-2">
          {decision.state === 'to-review' && (
            <button
              type="button"
              className={workButtonClass.small}
              onClick={() => { void context.run(() => agreeWith(context, decision, replacing)) }}
            >
              {t('work.decisions.agree')}
            </button>
          )}
          <button type="button" className={workButtonClass.small} onClick={() => setChanging(true)}>
            {t('work.change')}
          </button>
        </span>
      )}
      <WorkEarlierEntry
        context={context}
        decision={decision}
        replacing={replacing}
        onReplacing={changing ? undefined : setReplacing}
        className="basis-full"
      />
    </>
  )
}

/** Starts a work for something left undone, or says which one already has it. */
export function CreateWorkButton({ context, entry }: {
  context: WorkViewContext
  entry: WorkNotDone
}): React.ReactElement | null {
  const { t } = useTranslation()
  const draft = usePendingDraft(context)
  const include = includeOf(context.snapshot, entry.id)
  if (include) return <IncludedIn context={context} include={include} />
  if (entry.dismissedAt !== undefined) return null
  return (
    <button type="button" className={workButtonClass.small} onClick={() => context.createWorkFrom(draft([entry]))}>
      {t('work.decisions.createWork')}
    </button>
  )
}
