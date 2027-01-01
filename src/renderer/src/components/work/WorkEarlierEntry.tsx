import React from 'react'
import { useTranslation } from 'react-i18next'
import { decisionFollowUp, type WorkDecision, type WorkSnapshot } from '@shared/work'
import { includeOf, isWorkActive, linkedEntry } from '@/utils/workView'
import { EntrySource, type WorkViewContext } from './shared'

/** The earlier decision that accepting this one could replace. */
function replaceableEarlier(snapshot: WorkSnapshot, decision: WorkDecision): WorkDecision | undefined {
  if (decision.state !== 'to-review' || decision.link?.relation !== 'against') return undefined
  const earlier = linkedEntry(snapshot, decision)
  return earlier && 'state' in earlier && earlier.state !== 'replaced' ? earlier : undefined
}

/** Accepts a decision with what the user chose for the earlier one, if that choice still applies. */
export function agreeWith(context: WorkViewContext, decision: WorkDecision, replacing: boolean): Promise<WorkDecision> {
  return replacing && replaceableEarlier(context.snapshot, decision)
    ? context.api.acceptDecision(decision.id, true)
    : context.api.acceptDecision(decision.id)
}

/** What happens with the earlier decision when the user agrees with one that goes against it. */
function EarlierChoice({ context, decision, earlier, replacing, onReplacing }: {
  context: WorkViewContext
  decision: WorkDecision
  earlier: WorkDecision
  replacing: boolean
  onReplacing: (replacing: boolean) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const include = includeOf(context.snapshot, earlier.id)
  const holder = include && !include.doneAt
    ? context.snapshot.works.find((work) => work.id === include.workId && isWorkActive(work))
    : undefined
  const replaceHint = holder
    ? t('work.decisions.earlier.workGetsIt', { work: holder.title })
    : t(decisionFollowUp(context.snapshot, earlier)?.suggested
      ? 'work.decisions.earlier.goesToPending'
      : 'work.decisions.earlier.stillInProgress')
  const options = [
    { value: false, label: t('work.decisions.earlier.bothStand'), hint: t('work.decisions.earlier.bothStandHint') },
    { value: true, label: t('work.decisions.earlier.replaces'), hint: replaceHint },
  ]

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm text-text-secondary">{t('work.decisions.earlier.question')}</legend>
      {options.map((option) => (
        <label
          key={String(option.value)}
          className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-2.5 ${
            replacing === option.value ? 'border-text-primary bg-bg-tertiary' : 'border-border-visible'
          }`}
        >
          <input
            type="radio"
            className="mt-1 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            name={`earlier-${decision.id}`}
            checked={replacing === option.value}
            onChange={() => onReplacing(option.value)}
          />
          <span className="min-w-0 break-words">
            <span className="block text-base text-text-primary">{option.label}</span>
            <span className="block text-sm text-text-secondary">{option.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** The entry of another work that a decision follows or goes against, next to it. */
export function WorkEarlierEntry({ context, decision, replacing, onReplacing, className = '' }: {
  context: WorkViewContext
  decision: WorkDecision
  replacing: boolean
  /** Absent while the choice is not offered. */
  onReplacing?: (replacing: boolean) => void
  className?: string
}): React.ReactElement | null {
  const { t } = useTranslation()
  const earlier = linkedEntry(context.snapshot, decision)
  if (!decision.link || !earlier) return null
  const { relation } = decision.link
  // Once the user decided, it is only history.
  const warns = relation === 'against' && decision.state === 'to-review'
  const subject = 'state' in earlier
    ? earlier.author === 'user' ? 'yours' : 'decision'
    : earlier.dismissedAt === undefined ? 'leftOut' : 'dismissed'
  const replaceable = replaceableEarlier(context.snapshot, decision)

  return (
    <div className={`flex min-w-0 flex-col gap-3 ${className}`}>
      <div className={`flex flex-col gap-2 rounded-lg border bg-bg-primary px-4 py-3 ${warns ? 'border-warning' : 'border-border'}`}>
        <p className={`text-sm ${warns ? 'text-warning' : 'text-text-secondary'}`}>
          {t(`work.decisions.earlier.${relation}.${subject}`)}
          {'state' in earlier && earlier.state === 'replaced' && (
            <span className="ml-2 text-text-secondary">{t('work.decisions.earlier.alreadyReplaced')}</span>
          )}
        </p>
        <p className="whitespace-pre-wrap break-words text-base text-text-primary">{earlier.what}</p>
        <EntrySource context={context} entry={earlier} hideStage hideTime />
      </div>
      {onReplacing && replaceable && (
        <EarlierChoice
          context={context}
          decision={decision}
          earlier={replaceable}
          replacing={replacing}
          onReplacing={onReplacing}
        />
      )}
    </div>
  )
}
