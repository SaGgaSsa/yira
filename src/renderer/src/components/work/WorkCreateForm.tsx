import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WORK_LIMITS, WORK_STAGES, type Work, type WorkFlow, type WorkStage } from '@shared/work'
import { splitLines, startBlocker } from '@/utils/workView'
import {
  BackButton,
  DiscardWorkButton,
  WorkPageLayout,
  workButtonClass,
  workFieldClass,
  type WorkViewContext,
} from './shared'

const ACTORS: Record<WorkStage, string> = {
  define: 'actorDefine',
  design: 'actorDesign',
  implement: 'actorImplement',
  test: 'actorCheck',
  review: 'actorCheck',
  close: 'actorClose',
}

/** New work, or one that is still being defined. `initial` fills a new one. */
export function WorkCreateForm({ context, work, initial }: {
  context: WorkViewContext
  work?: Work
  initial?: { title: string; objective: string; workspaceIds: string[] }
}): React.ReactElement {
  const { t } = useTranslation()
  const [title, setTitle] = useState(work?.title ?? initial?.title ?? '')
  const [objective, setObjective] = useState(work?.objective ?? initial?.objective ?? '')
  const [criteriaText, setCriteriaText] = useState(work?.criteria.join('\n') ?? '')
  const [workspaceIds, setWorkspaceIds] = useState<string[]>(work?.workspaceIds ?? initial?.workspaceIds ?? [])
  const [flow, setFlow] = useState<WorkFlow>(work?.flow ?? context.defaults.defaultFlow)
  const [saving, setSaving] = useState(false)
  const criteria = splitLines(criteriaText)
  const blocker = startBlocker({ title, objective, criteria, workspaceIds })
  // Criteria are only needed to start.
  const savable = Boolean(title.trim() && objective.trim()) && workspaceIds.length > 0

  const submit = async (start: boolean) => {
    const fields = { title: title.trim(), objective: objective.trim(), criteria, workspaceIds }
    let workId = work?.id
    setSaving(true)
    const saved = await context.run(async () => {
      if (work) await context.api.updateWork(work.id, fields)
      else workId = (await context.api.createWork({ ...fields, flow })).id
      if (start && workId) await context.api.startWork(workId)
    })
    setSaving(false)
    if (saved && start && workId) context.openWork(workId)
    else if (saved) context.openList()
    // It was created but could not start: stay on it instead of creating it twice.
    else if (!work && workId) context.openWork(workId)
  }

  const toggleWorkspace = (id: string, checked: boolean) => {
    setWorkspaceIds((current) => checked ? [...current, id] : current.filter((candidate) => candidate !== id))
  }

  const skipped = (stage: WorkStage) => flow === 'short' && (stage === 'design' || stage === 'review')
  const actors = (
    <>
      <h2 className="text-base font-semibold text-text-display">{t('work.create.actors')}</h2>
      <ol>
        {WORK_STAGES.map((stage, index) => (
          <li key={stage} className="flex items-baseline gap-3 border-t border-border py-3">
            <span className="w-4 shrink-0 font-mono text-xs text-text-secondary">{index + 1}</span>
            <h3 className="w-24 shrink-0 text-sm font-semibold text-text-display">{t(`work.stages.${stage}`)}</h3>
            <div className="min-w-0 text-sm text-text-primary">
              {t(`work.create.${skipped(stage) ? 'actorSkipped' : ACTORS[stage]}`)}
              {stage === 'design' && !skipped(stage) && (
                <p className="text-xs text-text-secondary">{t('work.create.actorDesignNote')}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-auto flex flex-col gap-3">
        {blocker && (
          <p id="work-start-blocker" className="text-xs text-warning">
            {t(`work.create.${blocker}`, { count: WORK_LIMITS.listItems })}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {work && <DiscardWorkButton context={context} workId={work.id} />}
          <button
            type="button"
            className={workButtonClass.secondary}
            disabled={saving || !savable}
            onClick={() => { void submit(false) }}
          >
            {t('work.save')}
          </button>
          <button
            type="button"
            className={workButtonClass.primary}
            disabled={saving || blocker !== null}
            aria-describedby={blocker ? 'work-start-blocker' : undefined}
            onClick={() => { void submit(true) }}
          >
            {t('work.create.start')}
          </button>
        </div>
      </div>
    </>
  )

  return (
    <WorkPageLayout aside={actors} asideLabel={t('work.create.actors')}>
      <div className="flex flex-col items-start gap-2">
        <BackButton onClick={context.openList} />
        <h1 className="text-xl font-semibold text-text-display">
          {t(work ? 'work.create.editTitle' : 'work.create.newTitle')}
        </h1>
      </div>

      <label className="flex flex-col gap-2 text-sm font-semibold text-text-display">
        {t('work.create.title')}
        <input className={`${workFieldClass} font-normal`} value={title} maxLength={WORK_LIMITS.title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold text-text-display">
        {t('work.create.objective')}
        <textarea className={`${workFieldClass} font-normal`} rows={3} value={objective} maxLength={WORK_LIMITS.text} onChange={(event) => setObjective(event.target.value)} />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold text-text-display">
        {t('work.create.criteria')}
        <span className="text-xs font-normal text-text-secondary">{t('work.create.criteriaHint')}</span>
        <textarea className={`${workFieldClass} font-normal`} rows={4} value={criteriaText} onChange={(event) => setCriteriaText(event.target.value)} />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold text-text-display">{t('work.create.workspaces')}</legend>
        {context.workspaces.length === 0 ? (
          <p className="text-sm text-text-secondary">{t('work.create.noWorkspaces')}</p>
        ) : (
          <ul className="rounded-lg border border-border-subtle bg-bg-secondary">
            {context.workspaces.map((workspace) => (
              <li key={workspace.id} className="border-b border-border last:border-b-0">
                <label className="flex items-center gap-3 px-3 py-2.5 text-sm text-text-primary">
                  <input
                    type="checkbox"
                    checked={workspaceIds.includes(workspace.id)}
                    onChange={(event) => toggleWorkspace(workspace.id, event.target.checked)}
                  />
                  <span className="min-w-0 truncate">{workspace.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-text-secondary">{t('work.create.workspacesHint')}</p>
      </fieldset>

      <fieldset className="shrink-0">
        <legend className="mb-2 text-sm font-semibold text-text-display">{t('work.create.flow')}</legend>
        <div className="grid gap-3 @xl:grid-cols-2">
          {(['full', 'short'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={flow === option}
              // The flow is chosen when the work is created.
              disabled={work !== undefined}
              className={`flex flex-col gap-1 rounded-lg border px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed ${
                flow === option ? 'border-text-primary bg-bg-tertiary' : 'border-border-visible'
              }`}
              onClick={() => setFlow(option)}
            >
              <span className="text-sm font-semibold text-text-display">
                {t(option === 'full' ? 'work.create.flowFull' : 'work.create.flowShort')}
              </span>
              <span className="text-xs text-text-secondary">
                {t(option === 'full' ? 'work.create.flowFullHint' : 'work.create.flowShortHint')}
              </span>
            </button>
          ))}
        </div>
      </fieldset>
    </WorkPageLayout>
  )
}
