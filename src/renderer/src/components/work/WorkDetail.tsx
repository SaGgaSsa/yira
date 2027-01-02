import React, { useState } from 'react'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { WORK_STAGES, type Work, type WorkStage, type WorkTaskStage } from '@shared/work'
import { taskStatus } from '@/utils/workView'
import { CreateWorkButton, DecisionActions, IncludedEntries } from './entries'
import { SegmentedControl } from '../settings/controls'
import { QuestionCard, WorkPageHeader, WorkPageLayout, WorkspaceChip, type WorkFocus, type WorkViewContext } from './shared'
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

function Section({ title, children }: {
  title: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-base font-semibold text-text-display">{title}</h3>
      {children}
    </section>
  )
}

/** A decision or something left undone, with its actions beside the text. */
function EntryRow({ what, details, children }: {
  what: string
  details: React.ReactNode
  /** Direct children of the row, so the ones that take a whole line can wrap. */
  children: React.ReactNode
}): React.ReactElement {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1">
      <div className="min-w-0 flex-[1_1_280px] break-words">
        <p className="whitespace-pre-wrap text-base text-text-primary">{what}</p>
        <div className="text-sm text-text-secondary">{details}</div>
      </div>
      {children}
    </li>
  )
}

export function WorkDetail({ context, work, focus }: {
  context: WorkViewContext
  work: Work
  focus?: WorkFocus
}): React.ReactElement {
  const { t } = useTranslation()
  const [addingTask, setAddingTask] = useState(focus?.newTask !== undefined)
  // A task is read under the graph; its form is among the stages.
  const [chosenView, setChosenView] = useState<DetailView>(focus?.taskId ? 'progress' : focus?.newTask ? 'stages' : rememberedView)
  // The task to answer, chosen from the stages.
  const [answeredTaskId, setAnsweredTaskId] = useState<string>()
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  // A design session still open after the approval can ask; no task has these, so they are answered here.
  const looseQuestions = work.phase === 'tasks'
    ? context.snapshot.questions.filter((question) => (
      question.workId === work.id && question.answer === undefined && question.taskIds.length === 0
    ))
    : []
  const reached = work.phase === 'tasks' || work.phase === 'done'
  const view: DetailView = tasks.length > 0 ? chosenView : 'stages'
  const chooseView = (next: DetailView) => {
    rememberedView = next
    setChosenView(next)
  }
  // A jump to the questions of a task, not a chosen view: it is not remembered.
  const answerTask = (taskId: string) => {
    setAnsweredTaskId(taskId)
    setChosenView('progress')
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
          <>
            <Section title={t('work.detail.objective')}>
              <p className="whitespace-pre-wrap break-words text-base text-text-primary">{work.objective}</p>
              <WorkImages context={context} work={work} />
            </Section>
            {work.criteria.length > 0 && (
              <Section title={t('work.task.criteria')}>
                <ul className="list-disc break-words pl-4 text-base text-text-primary">
                  {work.criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}
                </ul>
              </Section>
            )}
          </>
        )}
        {stage === 'define' && context.snapshot.includes.some((include) => include.workId === work.id) && (
          <Section title={t('work.backlog.title')}><IncludedEntries context={context} workId={work.id} /></Section>
        )}
        {stage === 'design' && work.design.status === 'approved' && (
          <>
            {work.design.summary && (
              <Section title={t('work.design.summary')}>
                <p className="whitespace-pre-wrap break-words text-base text-text-primary">{work.design.summary}</p>
              </Section>
            )}
            {work.design.contract && (
              <Section title={t('work.design.contract')}>
                <p className="whitespace-pre-wrap break-words font-mono text-base text-text-primary">{work.design.contract}</p>
              </Section>
            )}
          </>
        )}
        {stageTasks.length > 0 && (
          <div className="flex flex-col gap-3">
            {stageTasks.map((task) => (
              <WorkTaskRow key={task.id} context={context} work={work} task={task} onAnswer={answerTask} />
            ))}
          </div>
        )}
        {decisions.length > 0 && (
          <Section title={t('work.detail.decisions')}>
            <ul className="flex flex-col gap-3">
              {decisions.map((decision) => {
                const meta = [decision.taskId, decision.author === 'user' && t('work.detail.youDecided')]
                  .filter(Boolean).join(' · ')
                return (
                  <EntryRow key={decision.id} what={decision.what} details={meta && <p>{meta}</p>}>
                    <DecisionActions context={context} decision={decision} />
                  </EntryRow>
                )
              })}
            </ul>
          </Section>
        )}
        {notDone.length > 0 && (
          <Section title={t('work.detail.notDone')}>
            <ul className="flex flex-col gap-3">
              {notDone.map((entry) => {
                const meta = [entry.taskId, entry.dismissedAt !== undefined && t('work.decisions.dismissed')]
                  .filter(Boolean).join(' · ')
                return (
                  <EntryRow
                    key={entry.id}
                    what={entry.what}
                    details={(
                      <>
                        {meta && <p>{meta}</p>}
                        <p>{t('work.decisions.reason')}: {entry.reason}</p>
                        <p>{t('work.decisions.resumeWhen')}: {entry.resumeWhen}</p>
                      </>
                    )}
                  >
                    <CreateWorkButton context={context} entry={entry} />
                  </EntryRow>
                )
              })}
            </ul>
          </Section>
        )}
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

  if (view === 'progress') return <WorkProgress context={context} work={work} header={header} initialTaskId={answeredTaskId ?? focus?.taskId} />

  return (
    <WorkPageLayout
      header={header}
      asideLabel={t('work.detail.actions')}
      aside={<WorkDetailAside context={context} work={work} onAddTask={() => setAddingTask(true)} />}
    >
      {addingTask && work.phase === 'tasks' && (
        <WorkTaskForm context={context} work={work} draft={focus?.newTask} onClose={() => setAddingTask(false)} />
      )}

      {looseQuestions.map((question) => <QuestionCard key={question.id} context={context} question={question} />)}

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
            <li key={stage} className="flex flex-col gap-2 border-t border-border py-5 first:border-t-0 first:pt-0 @4xl:flex-row @4xl:gap-4" data-work-stage={stage}>
              <div className="flex gap-3 @4xl:w-48 @4xl:shrink-0">
                <span className="w-4 shrink-0 pt-0.5 tabular-nums text-sm text-text-secondary">
                  {passed ? <Check size={14} className="text-success" aria-hidden="true" /> : index + 1}
                </span>
                <div className="min-w-0">
                  <h2 className={`text-lg font-semibold ${color}`}>{t(`work.stages.${stage}`)}</h2>
                  {!skipped && <p className="text-sm text-text-secondary">{t(`work.detail.${ACTORS[stage]}`)}</p>}
                </div>
              </div>
              <div className="flex min-w-0 max-w-[110ch] flex-1 flex-col gap-5 text-base">{stageBody(stage, skipped)}</div>
            </li>
          )
        })}
      </ol>
    </WorkPageLayout>
  )
}
