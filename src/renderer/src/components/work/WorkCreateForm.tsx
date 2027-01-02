import React, { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ENVIRONMENT_LIMITS, environmentsForWorkspaces } from '@shared/environments'
import { WORK_LIMITS, WORK_STAGES, type Work, type WorkFlow, type WorkStage } from '@shared/work'
import { WORK_BOT_STAGES, type WorkStageBot, type WorkStageBots } from '@shared/workBots'
import { usePromptImages } from '@/hooks/usePromptImages'
import { leaveUnsavedChanges, useUnsavedChanges } from '@/hooks/useUnsavedChanges'
import { changedAndLeftOut, filterPending, includeOf, splitLines, startBlocker } from '@/utils/workView'
import { PromptImageStrip } from '../PromptImageStrip'
import { MultiSelectMenu } from '../SelectMenu'
import {
  DiscardWorkButton,
  RemovableChip,
  WorkPageHeader,
  WorkPageLayout,
  linkClass,
  workButtonClass,
  workFieldClass,
  type NewWorkDraft,
  type WorkViewContext,
} from './shared'
import { WorkPendingTable } from './WorkPendingTable'
import { StageBotExceptions, StageBotSelect } from './WorkStageBots'

const ACTORS: Record<WorkStage, string> = {
  define: 'actorDefine',
  design: 'actorDesign',
  implement: 'actorImplement',
  test: 'actorCheck',
  review: 'actorCheck',
  close: 'actorClose',
}

function sameStageBot(left: WorkStageBot | undefined, right: WorkStageBot | undefined): boolean {
  const workspaces = left?.workspaces ?? {}
  const other = right?.workspaces ?? {}
  return left?.botId === right?.botId
    && Object.keys(workspaces).length === Object.keys(other).length
    && Object.entries(workspaces).every(([id, botId]) => other[id] === botId)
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
  const [environmentIds, setEnvironmentIds] = useState<string[]>(work?.environmentIds ?? [])
  const [flow, setFlow] = useState<WorkFlow>(work?.flow ?? context.defaults.defaultFlow)
  const [bots, setBots] = useState<WorkStageBots>(() => work ? work.bots ?? {} : context.defaults.bots)
  const [saving, setSaving] = useState(false)
  const objectiveRef = useRef<HTMLTextAreaElement | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)
  const objectiveImages = usePromptImages({
    textareaRef: objectiveRef,
    text: objective,
    setText: setObjective,
    setError: setImageError,
    initialImages: work?.images,
    loadPreview: work && ((number) => context.api.readImage(work.id, number)),
    maxTextLength: WORK_LIMITS.text,
    skipCitedNumbers: true,
  })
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
  const environments = context.dbxEnabled ? environmentsForWorkspaces(context.environments, workspaceIds) : []
  const chosenEnvironments = environments.filter((environment) => environmentIds.includes(environment.id))
  const criteria = splitLines(criteriaText)
  const blocker = startBlocker({ title, objective, criteria, workspaceIds })
  const [opened] = useState({ title, objective, criteriaText })
  useUnsavedChanges(title !== opened.title || objective !== opened.objective || criteriaText !== opened.criteriaText)
  // Criteria are only needed to start.
  const savable = Boolean(title.trim() && objective.trim()) && workspaceIds.length > 0

  const changeWorkspaces = (next: string[]) => {
    const kept = environmentsForWorkspaces(context.environments, next).map(({ id }) => id)
    setWorkspaceIds(next)
    setEnvironmentIds((current) => current.filter((id) => kept.includes(id)))
  }

  const submit = async (start: boolean) => {
    const attached = objectiveImages.images.flatMap(({ number, path }) => {
      // Saving keeps the files in the work's folder: use that path if this form already saved it.
      const saved = work?.images?.find((image) => image.number === number)?.path ?? path
      return saved ? [{ number, path: saved }] : []
    })
    const fields = {
      title: title.trim(),
      objective: objective.trim(),
      criteria,
      workspaceIds,
      bots,
      pending,
      ...(attached.length > 0 || work?.images?.length ? { images: attached } : {}),
      // An empty list is only sent to clear the ones the work had; without DBX they are left as they are.
      ...(context.dbxEnabled && (environments.length > 0 || work?.environmentIds?.length)
        ? { environmentIds: chosenEnvironments.map(({ id }) => id) }
        : {}),
    }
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
        {WORK_STAGES.map((stage, index) => {
          // Without bots the column only says who does each stage.
          const botStage = context.bots.length > 0 && !skipped(stage)
            ? WORK_BOT_STAGES.find((candidate) => candidate === stage)
            : undefined
          const choice = botStage && {
            stage: botStage,
            value: bots,
            onChange: setBots,
            bots: context.bots,
            providers: context.providers,
          }
          return (
            <li key={stage} className="flex flex-wrap items-baseline gap-x-3 gap-y-2 border-t border-border py-3">
              <span className="w-4 shrink-0 tabular-nums text-sm text-text-secondary">{index + 1}</span>
              <h3 className="w-24 shrink-0 text-base font-semibold text-text-display">{t(`work.stages.${stage}`)}</h3>
              {choice ? (
                <div className="flex w-full min-w-0 flex-col items-start gap-2 pl-7">
                  <StageBotSelect {...choice} />
                  <StageBotExceptions
                    {...choice}
                    workspaces={workspaceIds.map((id) => ({ id, name: context.workspaceName(id) }))}
                  />
                  {!sameStageBot(bots[choice.stage], context.defaults.bots[choice.stage]) && (
                    <p className="text-sm text-text-secondary">
                      {t('work.bots.changed')}{' '}
                      <button
                        type="button"
                        className={linkClass}
                        onClick={() => setBots((current) => {
                          const next = { ...current }
                          const saved = context.defaults.bots[choice.stage]
                          if (saved) next[choice.stage] = saved
                          else delete next[choice.stage]
                          return next
                        })}
                      >
                        {t('work.bots.useSettings')}
                      </button>
                    </p>
                  )}
                </div>
              ) : (
                <div className="min-w-0 flex-1 text-base text-text-primary">
                  {t(`work.create.${skipped(stage) ? 'actorSkipped' : ACTORS[stage]}`)}
                  {stage === 'design' && !skipped(stage) && (
                    <p className="text-sm text-text-secondary">{t('work.create.actorDesignNote')}</p>
                  )}
                </div>
              )}
            </li>
          )
        })}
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
            disabled={saving || objectiveImages.isSaving || !savable}
            onClick={() => { void submit(false) }}
          >
            {t('work.save')}
          </button>
          <button
            type="button"
            className={workButtonClass.primary}
            disabled={saving || objectiveImages.isSaving || blocker !== null}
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
      header={<WorkPageHeader onBack={() => leaveUnsavedChanges(context.openList)} title={t(work ? 'work.create.editTitle' : 'work.create.newTitle')} />}
      aside={actors}
      asideLabel={t('work.create.actors')}
    >
      <label className="flex flex-col gap-2 text-base font-semibold text-text-display">
        {t('work.create.title')}
        <input className={`${workFieldClass} font-normal`} value={title} maxLength={WORK_LIMITS.title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-2 text-base font-semibold text-text-display">
          {t('work.create.objective')}
          <textarea ref={objectiveRef} className={`${workFieldClass} font-normal`} rows={initial?.objective.includes('\n') ? 8 : 4} value={objective} maxLength={WORK_LIMITS.text} onChange={(event) => setObjective(event.target.value)} onPaste={objectiveImages.paste} />
        </label>
        <PromptImageStrip
          images={objectiveImages.images}
          disabled={saving}
          onRemove={(id) => {
            objectiveImages.remove(id)
            objectiveRef.current?.focus()
          }}
        />
        {imageError && <p role="alert" className="text-sm text-danger">{imageError}</p>}
      </div>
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
              onChange={changeWorkspaces}
            />
            {workspaceIds.map((id) => {
              const name = context.workspaceName(id)
              return (
                <RemovableChip
                  key={id}
                  name={name}
                  removeLabel={t('work.create.removeWorkspace', { workspace: name })}
                  onRemove={() => changeWorkspaces(workspaceIds.filter((candidate) => candidate !== id))}
                />
              )
            })}
          </div>
        )}
        <p className="text-sm text-text-secondary">{t('work.create.workspacesHint')}</p>
      </fieldset>

      {environments.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-base font-semibold text-text-display">{t('work.environments.title')}</legend>
          <p className="text-sm text-text-secondary">{t('work.environments.hint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <MultiSelectMenu
              values={chosenEnvironments.map(({ id }) => id)}
              options={environments.map(({ id, name }) => ({ value: id, label: name }))}
              text={t('work.environments.choose')}
              ariaLabel={t('work.environments.title')}
              onChange={(next) => {
                if (next.length <= ENVIRONMENT_LIMITS.perSession) setEnvironmentIds(next)
              }}
            />
            {chosenEnvironments.map(({ id, name }) => (
              <RemovableChip
                key={id}
                name={name}
                removeLabel={t('work.environments.remove', { environment: name })}
                onRemove={() => setEnvironmentIds((current) => current.filter((candidate) => candidate !== id))}
              />
            ))}
          </div>
          {chosenEnvironments.length >= ENVIRONMENT_LIMITS.perSession && (
            <p className="text-sm text-text-secondary">
              {t('work.environments.limit', { max: ENVIRONMENT_LIMITS.perSession })}
            </p>
          )}
        </fieldset>
      )}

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
