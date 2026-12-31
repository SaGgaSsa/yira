import React from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkDecision, WorkNotDone } from '@shared/work'
import { askText, workButtonClass, type WorkViewContext } from './shared'

/** Agree with an agent's decision, or put the user's one in its place. */
export function DecisionActions({ context, decision }: {
  context: WorkViewContext
  decision: WorkDecision
}): React.ReactElement | null {
  const { t } = useTranslation()
  if (decision.state === 'replaced') return null

  const replace = async () => {
    const what = await askText(t('work.prompt.replaceTitle'), t('work.prompt.replaceWhat', { what: decision.what }))
    if (!what) return
    const why = await askText(t('work.prompt.replaceTitle'), t('work.prompt.replaceWhy'), t('work.save'))
    if (why) await context.run(() => context.api.replaceDecision(decision.id, { what, why }))
  }

  return (
    <span className="flex shrink-0 gap-3">
      {decision.author === 'agent' && decision.state === 'to-review' && (
        <button
          type="button"
          className={workButtonClass.small}
          onClick={() => { void context.run(() => context.api.acceptDecision(decision.id)) }}
        >
          {t('work.decisions.agree')}
        </button>
      )}
      <button type="button" className={workButtonClass.small} onClick={() => { void replace() }}>
        {t(decision.author === 'agent' ? 'work.change' : 'work.decisions.replace')}
      </button>
    </span>
  )
}

export function CreateWorkButton({ context, entry }: {
  context: WorkViewContext
  entry: WorkNotDone
}): React.ReactElement {
  const { t } = useTranslation()
  return (
    <button type="button" className={workButtonClass.small} onClick={() => context.createWorkFrom(entry)}>
      {t('work.decisions.createWork')}
    </button>
  )
}
