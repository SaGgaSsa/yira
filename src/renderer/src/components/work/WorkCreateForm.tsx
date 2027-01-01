import React, { useState } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { WORK_LIMITS, WORK_STAGES, type Work, type WorkFlow, type WorkStage } from '@shared/work'
import { changedAndLeftOut, filterPending, includeOf, splitLines, startBlocker } from '@/utils/workView'
import { MultiSelectMenu } from '../SelectMenu'
import {
  DiscardWorkButton,
  WorkPageHeader,
  WorkPageLayout,
  workButtonClass,
  workFieldClass,
  type NewWorkDraft,
  type WorkViewContext,
} from './shared'
import { WorkPendingTable } from './WorkPendingTable'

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
  initial?: NewWorkDraft
}): React.ReactElement {
  const { t } = useTranslation()
  const [title, setTitle] = useState(work?.title ?? initial?.title ?? '')
  const [objective, setObjective] = useState(work?.objective ?? initial?.objective ?? '')
  const [criteriaText, setCriteriaText] = useState(work?.criteria.join('\n') ?? t('work.create.defaultCriteria'))
  const [workspaceIds, setWorkspaceIds] = useState<string[]>(work?.workspaceIds ?? initial?.workspaceIds ?? [])
  const [flow, setFlow] = useState<WorkFlow>(work?.flow ?? context.defaults.defaultFlow)
  const [saving, setSaving] = useState(false)
  const [marked, setMarked] = useState<readonly string[]>(() => work
    ? context.snapshot.includes.filter((include) => include.workId === work.id).map((include) => include.entryId)
    : initial?.pendingIds ?? [])
  // The ones marked beforehand go first; marking another does not move the rows.
  const [first] = useState(() => new Set(marked))
  // Free entries, and the ones this work already has.
  const available = changedAndLeftOut(context.snapshot).filter(({ entry }) => {
    const include = includeOf(context.snapshot, entry.id)
    return include ? include.workId === work?.id : entry.dismissedAt === undefined
  })
  const offered = filterPending(context.snapshot, available, { workspaceIds })
    .sort((left, right) => Number(first.has(right.entry.id)) - Number(first.has(left.entry.id)))
  // What left the chosen workspaces stays marked, but is not sent.
  const pending = offered.map(({ entry }) => entry.id).filter((id) => marked.includes(id))
  const criteria = splitLines(criteriaText)
  const blocker = startBlocker({ title, objective, criteria, workspaceIds })
  // Criteria are only needed to start.
  const savable = Boolean(title.trim() && objective.trim()) && workspaceIds.length > 0

  const submit = async (start: boolean) => {
    const fields = { title: title.trim(), objective: objective.trim(), criteria, workspaceIds, pending }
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

  const skipped = (stage: WorkStage) => flow === 'short' && (stage === 'design' || stage === 'review')
  const actors = (
    <>
      <h2 className="text-base font-semibold text-text-display">{t('work.create.actors')}</h2>
      <ol>
        {WORK_STAGES.map((stage, index) => (
          <li key={stage} className="flex items-baseline gap-3 border-t border-border py-3">
            <span className="w-4 shrink-0 tabular-nums text-sm text-text-secondary">{index + 1}</span>
            <h3 className="w-24 shrink-0 text-base font-semibold text-text-display">{t(`work.stages.${stage}`)}</h3>
            <div className="min-w-0 text-base text-text-primary">
              {t(`work.create.${skipped(stage) ? 'actorSkipped' : ACTORS[stage]}`)}
              {stage === 'design' && !skipped(stage) && (
                <p className="text-sm text-text-secondary">{t('work.create.actorDesignNote')}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-auto flex flex-col gap-3">
        {blocker && (
          <p id="work-start-blocker" className="text-sm text-warning">
            {t(`work.create.${blocker}`, { count: WORK_LIMITS.listItems })}
          </p>
        )}
        {pending.length > 0 && (
          <p className="text-sm text-text-secondary">{t('work.backlog.includes', { count: pending.length })}</p>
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
    <WorkPageLayout
      header={<WorkPageHeader onBack={context.openList} title={t(work ? 'work.create.editTitle' : 'work.create.newTitle')} />}
      aside={actors}
      asideLabel={t('work.create.actors')}
    >
      <label className="flex flex-col gap-2 text-base font-semibold text-text-display">
        {t('work.create.title')}
        <input className={`${workFieldClass} font-normal`} value={title} maxLength={WORK_LIMITS.title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="flex flex-col gap-2 text-base font-semibold text-text-display">
        {t('work.create.objective')}
        <textarea className={`${workFieldClass} font-normal`} rows={initial?.objective.includes('\n') ? 8 : 4} value={objective} maxLength={WORK_LIMITS.text} onChange={(event) => setObjective(event.target.value)} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-base font-semibold text-text-display">{t('work.create.workspaces')}</legend>
        {context.workspaces.length === 0 ? (
          <p className="text-base text-text-secondary">{t('work.create.noWorkspaces')}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <MultiSelectMenu
              values={workspaceIds}
              options={context.workspaces.map(({ id, name }) => ({ value: id, label: name }))}
              text={t('work.create.chooseWorkspaces')}
              ariaLabel={t('work.create.workspaces')}
              onChange={setWorkspaceIds}
            />
            {workspaceIds.map((id) => {
              const name = context.workspaceName(id)
              return (
                <span key={id} className="inline-flex min-w-0 max-w-60 items-center gap-1 rounded-full border border-border-visible bg-bg-tertiary py-1 pl-3 pr-1.5 text-base text-text-primary">
                  <span className="min-w-0 truncate" title={name}>{name}</span>
                  <button
                    type="button"
                    aria-label={t('work.create.removeWorkspace', { workspace: name })}
                    className="shrink-0 rounded-full p-0.5 text-text-secondary hover:text-text-display focus-visible:outline-2 focus-visible:outline-accent"
                    onClick={() => setWorkspaceIds((current) => current.filter((candidate) => candidate !== id))}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </span>
              )
            })}
          </div>
        )}
        <p className="text-sm text-text-secondary">{t('work.create.workspacesHint')}</p>
      </fieldset>

      <WorkPendingTable
        context={context}
        items={offered}
        hasWorkspaces={workspaceIds.length > 0}
        checked={marked}
        onToggle={(id, checked) => setMarked((current) => checked ? [...current, id] : current.filter((candidate) => candidate !== id))}
      />

      <label className="flex flex-col gap-2 text-base font-semibold text-text-display">
        {t('work.create.criteria')}
        <span className="text-sm font-normal text-text-secondary">{t('work.create.criteriaHint')}</span>
        <textarea className={`${workFieldClass} font-normal`} rows={4} value={criteriaText} onChange={(event) => setCriteriaText(event.target.value)} />
      </label>

      <fieldset className="shrink-0">
        <legend className="mb-2 text-base font-semibold text-text-display">{t('work.create.flow')}</legend>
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
              <span className="text-base font-semibold text-text-display">
                {t(option === 'full' ? 'work.create.flowFull' : 'work.create.flowShort')}
              </span>
              <span className="text-sm text-text-secondary">
                {t(option === 'full' ? 'work.create.flowFullHint' : 'work.create.flowShortHint')}
              </span>
            </button>
          ))}
        </div>
      </fieldset>
    </WorkPageLayout>
  )
}
