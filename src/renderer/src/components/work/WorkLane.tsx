import React from 'react'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  WORK_STAGES,
  isTaskFinished,
  pendingDependencies,
  workStageOf,
  type Work,
  type WorkStage,
  type WorkTask,
} from '@shared/work'
import { liveWorkSessions, taskRound, taskStatus, undeliveredMessages } from '@/utils/workView'
import { WorkspaceChip, workButtonClass, workToneClass, type WorkViewContext } from './shared'

export const workLaneColumns = 'grid grid-cols-[minmax(0,.82fr)_minmax(0,.82fr)_minmax(0,1.32fr)_minmax(0,1.08fr)_minmax(0,1.08fr)_minmax(0,.7fr)] gap-3'

function Passed({ label }: { label: string }): React.ReactElement {
  return (
    <p className="flex items-center gap-1 text-sm text-text-primary">
      <Check size={12} className="shrink-0 text-success" aria-hidden="true" />
      {label}
    </p>
  )
}

function Note({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'muted' | 'warning' | 'primary' }): React.ReactElement {
  const color = tone === 'warning' ? 'text-warning' : tone === 'primary' ? 'text-text-primary' : 'text-text-secondary'
  return <p className={`break-words text-sm ${color}`}>{children}</p>
}

function TaskCard({ context, task }: { context: WorkViewContext; task: WorkTask }): React.ReactElement {
  const { t } = useTranslation()
  const status = taskStatus(task, context.snapshot, context.sessions)
  const round = taskRound(task, task.stage)
  return (
    <button
      type="button"
      className={`flex min-w-0 flex-col items-start gap-1.5 rounded-lg border bg-bg-tertiary px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent ${
        status.tone === 'warning' ? 'border-warning/40' : 'border-border-visible'
      }`}
      onClick={() => context.openWork(task.workId, { taskId: task.id })}
    >
      <span className="flex max-w-full items-center gap-2">
        <span className="shrink-0 tabular-nums text-sm text-text-secondary">{task.id}</span>
        <WorkspaceChip name={context.workspaceName(task.workspaceId)} />
      </span>
      <span className="max-w-full break-words text-base font-semibold text-text-display">{task.title}</span>
      <span className={`text-sm ${workToneClass[status.tone]}`}>
        {t(`work.status.${status.key}`, { count: status.count, tasks: status.tasks })}
        {round > 1 && `, ${t('work.status.round', { number: round })}`}
      </span>
    </button>
  )
}

export function WorkLane({ context, work }: { context: WorkViewContext; work: Work }): React.ReactElement {
  const { t } = useTranslation()
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  const undelivered = undeliveredMessages(context.snapshot, context.sessions, context.now, work.id).length
  const inTasks = work.phase === 'tasks'
  const empty = <p className="text-sm text-text-secondary"><span aria-hidden="true">{t('work.none')}</span><span className="sr-only">{t('work.notYet')}</span></p>
  const skipped = <Note>{t('work.list.notApplicable')}</Note>

  const taskColumn = (stage: 'implement' | 'test' | 'review') => {
    const inStage = inTasks ? tasks.filter((task) => task.stage === stage) : []
    const blocked = stage === 'implement'
      ? inStage.filter((task) => pendingDependencies(task, tasks).length > 0)
      : []
    const cards = inStage.filter((task) => !blocked.includes(task))
    if (inStage.length === 0) return empty
    return (
      <>
        {cards.map((task) => <TaskCard key={task.id} context={context} task={task} />)}
        {blocked.length > 0 && (
          <Note>
            {t('work.list.later', {
              tasks: blocked.map((task) => t('work.list.laterItem', {
                id: task.id,
                dependencies: pendingDependencies(task, tasks).join(', '),
              })).join('; '),
            })}
          </Note>
        )}
      </>
    )
  }

  const designColumn = () => {
    if (work.flow === 'short') return skipped
    if (inTasks) return <Passed label={t('work.list.approved')} />
    if (work.phase !== 'design') return empty
    if (work.design.status === 'submitted') {
      return (
        <>
          <Note tone="warning">{t('work.list.designSubmitted')}</Note>
          <Note>{t('work.list.proposed', { count: work.design.tasks.length })}</Note>
        </>
      )
    }
    if (work.design.status === 'changes-requested') return <Note tone="primary">{t('work.list.designChanges')}</Note>
    const designing = liveWorkSessions(context.snapshot, context.sessions, work.id).length > 0
    return <Note tone="primary">{t(designing ? 'work.list.designing' : 'work.list.designNotStarted')}</Note>
  }

  const closeColumn = () => {
    if (!inTasks || tasks.length === 0) return empty
    if (workStageOf(work, context.snapshot.tasks) === 'close') return <Note tone="warning">{t('work.list.readyToClose')}</Note>
    return <Note>{t('work.list.progress', { done: tasks.filter(isTaskFinished).length, total: tasks.length })}</Note>
  }

  const columns: Record<WorkStage, React.ReactNode> = {
    define: work.phase === 'define'
      ? <Note tone="primary">{t('work.list.defining')}</Note>
      : <Passed label={t('work.list.defined')} />,
    design: designColumn(),
    implement: taskColumn('implement'),
    test: taskColumn('test'),
    review: work.flow === 'short' ? skipped : taskColumn('review'),
    close: closeColumn(),
  }
  const action = work.phase === 'define' ? 'keepDefining' : work.phase === 'design' ? 'seeDesign' : 'open'

  return (
    <li className="flex min-w-0 shrink-0 flex-col gap-2 rounded-xl border border-border-subtle bg-bg-secondary px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 break-words text-base font-semibold text-text-display">{work.title}</h3>
        {work.workspaceIds.map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
        <span className="flex-1" />
        {undelivered > 0 && <span className="text-sm text-warning">{t('work.list.undelivered', { count: undelivered })}</span>}
        <button type="button" className={workButtonClass.small} onClick={() => context.openWork(work.id)}>
          {t(`work.list.${action}`)}
        </button>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className={`${workLaneColumns} min-w-[760px]`}>
          {WORK_STAGES.map((stage) => (
            <div key={stage} className="flex min-w-0 flex-col gap-2" data-work-column={stage}>
              <h4 className="nd-label text-text-secondary @4xl:sr-only">{t(`work.stages.${stage}`)}</h4>
              {columns[stage]}
            </div>
          ))}
        </div>
      </div>
    </li>
  )
}
