import React, { useState } from 'react'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { WORK_STAGES, type Work, type WorkStage, type WorkTaskStage } from '@shared/work'
import { taskStatus } from '@/utils/workView'
import { CreateWorkButton, DecisionActions, IncludedEntries } from './entries'
import { SegmentedControl } from '../settings/controls'
import { WorkPageHeader, WorkPageLayout, WorkspaceChip, type WorkFocus, type WorkViewContext } from './shared'
import { WorkDetailAside } from './WorkDetailAside'
import { WorkImages } from './WorkImages'
import { WorkProgress } from './WorkProgress'
import { WorkTaskForm } from './WorkTaskForm'
import { WorkTaskRow } from './WorkTaskRow'

const ACTORS: Record<WorkStage, string> = {
  define: 'actorYou',
  design: 'actorDesign',
  implement: 'actorImplement',
  test: 'actorCheck',
  review: 'actorCheck',
  close: 'actorYou',
}

/** Task stages listed under each work stage; finished tasks end under Close. */
const STAGE_TASKS: Record<WorkStage, readonly WorkTaskStage[]> = {
  define: [],
  design: [],
  implement: ['implement'],
  test: ['test'],
  review: ['review'],
  close: ['done', 'discarded'],
}

type DetailView = 'stages' | 'progress'

/** Last view the user chose, kept while the app runs. */
let rememberedView: DetailView = 'stages'

function Line({ label, children, action }: {
  label: string
  children: React.ReactNode
  action?: React.ReactNode
}): React.ReactElement {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base">
      <span className="w-24 shrink-0 text-sm text-text-secondary">{label}</span>
      <div className="min-w-0 flex-[1_1_220px] break-words text-text-primary">{children}</div>
      {action}
    </div>
  )
}

export function WorkDetail({ context, work, focus }: {
  context: WorkViewContext
  work: Work
  focus?: WorkFocus
}): React.ReactElement {
  const { t } = useTranslation()
  const [addingTask, setAddingTask] = useState(focus?.newTask !== undefined)
  // The images are not read until what was delivered is shown.
  const [definitionShown, setDefinitionShown] = useState(false)
  // A task is read under the graph; its form is among the stages.
  const [chosenView, setChosenView] = useState<DetailView>(focus?.taskId ? 'progress' : focus?.newTask ? 'stages' : rememberedView)
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  const reached = work.phase === 'tasks' || work.phase === 'done'
  const view: DetailView = tasks.length > 0 ? chosenView : 'stages'
  const chooseView = (next: DetailView) => {
    rememberedView = next
    setChosenView(next)
  }

  const isPassed = (stage: WorkStage): boolean => {
    if (work.phase === 'done') return stage !== 'design' || work.design.status === 'approved'
    if (stage === 'define') return work.phase !== 'define'
    if (stage === 'design') return work.design.status === 'approved'
    if (stage === 'close' || !reached || tasks.length === 0) return false
    const pendingStages: WorkTaskStage[] = stage === 'implement'
      ? ['implement']
      : stage === 'test' ? ['implement', 'test'] : ['implement', 'test', 'review']
    return tasks.every((task) => !pendingStages.includes(task.stage))
  }

  const stageBody = (stage: WorkStage, skipped: boolean) => {
    if (skipped) return <p className="text-sm text-text-secondary">{t('work.detail.skipped')}</p>
    const stageTasks = tasks.filter((task) => STAGE_TASKS[stage].includes(task.stage))
    const decisions = context.snapshot.decisions.filter((decision) => (
      decision.workId === work.id && decision.stage === stage && decision.state !== 'replaced'
    ))
    const notDone = context.snapshot.notDone.filter((entry) => entry.workId === work.id && entry.stage === stage)

    return (
      <>
        {stage === 'define' && (
          <Line label={t('work.detail.delivered')}>
            {t('work.detail.deliveredDefine', { count: work.criteria.length })}
            <details
              className="text-base text-text-secondary"
              onToggle={(event) => {
                if (event.currentTarget.open) setDefinitionShown(true)
              }}
            >
              <summary className="cursor-pointer">{t('work.detail.showDelivered')}</summary>
              <p className="mt-1 whitespace-pre-wrap">{work.objective}</p>
              {definitionShown && <WorkImages context={context} work={work} />}
              <ul className="list-disc pl-4">{work.criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}</ul>
            </details>
          </Line>
        )}
        {stage === 'define' && context.snapshot.includes.some((include) => include.workId === work.id) && (
          <Line label={t('work.backlog.title')}><IncludedEntries context={context} workId={work.id} /></Line>
        )}
        {stage === 'design' && work.design.status === 'approved' && (
          <Line label={t('work.detail.delivered')}>
            {t('work.detail.deliveredDesign', { count: work.design.tasks.length })}
            <details className="text-base text-text-secondary">
              <summary className="cursor-pointer">{t('work.detail.showDelivered')}</summary>
              <p className="mt-1 whitespace-pre-wrap">{work.design.summary}</p>
              <p className="mt-2 whitespace-pre-wrap font-mono">{work.design.contract}</p>
            </details>
          </Line>
        )}
        {stageTasks.map((task) => <WorkTaskRow key={task.id} context={context} work={work} task={task} />)}
        {decisions.map((decision) => (
          <Line
            key={decision.id}
            label={t(decision.author === 'user' ? 'work.detail.youDecided' : 'work.detail.agentDecided')}
            action={<DecisionActions context={context} decision={decision} />}
          >
            {decision.taskId ? `${decision.taskId}: ${decision.what}` : decision.what}
          </Line>
        ))}
        {notDone.map((entry) => (
          <Line
            key={entry.id}
            label={t('work.detail.notDone')}
            action={<CreateWorkButton context={context} entry={entry} />}
          >
            {entry.what}
            <p className="text-sm text-text-secondary">
              {entry.dismissedAt !== undefined && `${t('work.decisions.dismissed')} · `}
              {t('work.decisions.reason')}: {entry.reason} · {t('work.decisions.resumeWhen')}: {entry.resumeWhen}
            </p>
          </Line>
        ))}
        {stage === 'close' && work.phase === 'tasks' && (
          <p className="text-sm text-text-secondary">{t('work.detail.closeWhen')}</p>
        )}
      </>
    )
  }

  const header = (
    <WorkPageHeader
      onBack={context.openList}
      title={work.title}
      details={(
        <>
          {work.workspaceIds.map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
          {work.phase === 'done' && <span className="text-sm text-success">{t('work.list.closed')}</span>}
          {work.phase === 'discarded' && (
            <span className="min-w-0 break-words text-sm text-text-secondary">
              {t('work.list.discardedBecause', { reason: work.discardReason ?? '' })}
            </span>
          )}
        </>
      )}
    >
      {view === 'progress' && (
        <span className="flex items-center gap-3 text-sm text-text-secondary">
          {[
            isPassed('define') && 'work.progress.defined',
            isPassed('design') && work.flow === 'full' && 'work.progress.designApproved',
          ].map((label) => label && (
            <span key={label} className="flex items-center gap-1">
              <Check size={12} className="text-success" aria-hidden="true" />
              {t(label)}
            </span>
          ))}
        </span>
      )}
      {tasks.length > 0 && (
        <SegmentedControl
          ariaLabel={t('work.progress.viewLabel')}
          value={view}
          options={[
            { value: 'stages', label: t('work.progress.stages') },
            { value: 'progress', label: t('work.progress.progress') },
          ]}
          onChange={chooseView}
        />
      )}
    </WorkPageHeader>
  )

  if (view === 'progress') return <WorkProgress context={context} work={work} header={header} initialTaskId={focus?.taskId} />

  return (
    <WorkPageLayout
      header={header}
      asideLabel={t('work.detail.actions')}
      aside={<WorkDetailAside context={context} work={work} onAddTask={() => setAddingTask(true)} />}
    >
      {addingTask && work.phase === 'tasks' && (
        <WorkTaskForm context={context} work={work} draft={focus?.newTask} onClose={() => setAddingTask(false)} />
      )}

      <ol className="flex flex-col">
        {WORK_STAGES.map((stage, index) => {
          const skipped = work.flow === 'short' && (stage === 'design' || stage === 'review')
          const passed = !skipped && isPassed(stage)
          const current = work.phase === 'tasks' ? tasks.filter((task) => task.stage === stage) : []
          const waits = current.some((task) => taskStatus(task, context.snapshot, context.sessions).tone === 'warning')
          const color = current.length > 0
            ? waits ? 'text-warning' : 'text-accent'
            : passed ? 'text-text-display' : 'text-text-secondary'
          return (
            <li key={stage} className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0 @4xl:flex-row @4xl:gap-4" data-work-stage={stage}>
              <div className="flex gap-3 @4xl:w-48 @4xl:shrink-0">
                <span className="w-4 shrink-0 pt-0.5 tabular-nums text-sm text-text-secondary">
                  {passed ? <Check size={14} className="text-success" aria-hidden="true" /> : index + 1}
                </span>
                <div className="min-w-0">
                  <h2 className={`text-base font-semibold ${color}`}>{t(`work.stages.${stage}`)}</h2>
                  {!skipped && <p className="text-sm text-text-secondary">{t(`work.detail.${ACTORS[stage]}`)}</p>}
                </div>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3">{stageBody(stage, skipped)}</div>
            </li>
          )
        })}
      </ol>
    </WorkPageLayout>
  )
}
