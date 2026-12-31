import React from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isTaskFinished, openQuestionsOf, pendingDependencies, workStageOf, type Work } from '@shared/work'
import type { GraphNode, WorkGraph } from '@/utils/workGraph'
import { longestPath, unblockRanking } from '@/utils/workGraphAnalysis'
import { taskStatus } from '@/utils/workView'
import {
  MarkDoneButton,
  QuestionAnswers,
  SectionLabel,
  UndeliveredMessages,
  WorkspaceChip,
  workButtonClass,
  workToneClass,
  type WorkViewContext,
} from './shared'
import { TaskActions, TaskDetailsBody } from './WorkTaskActions'

const sectionClass = 'flex min-w-0 flex-col gap-2'

const COUNTS = [
  { key: 'answers', statuses: ['waitingAnswers'], tone: 'text-warning', always: true },
  { key: 'you', statuses: ['checkTest', 'checkReview', 'stopped', 'agentWaiting', 'agentFailed'], tone: 'text-warning', always: false },
  { key: 'working', statuses: ['agentWorking'], tone: 'text-accent', always: true },
  { key: 'blocked', statuses: ['waitingTasks'], tone: 'text-text-secondary', always: true },
  { key: 'ready', statuses: ['ready', 'agentFinished'], tone: 'text-text-secondary', always: false },
  { key: 'done', statuses: ['done'], tone: 'text-text-secondary', always: true },
]

/** Where the work stands: what to answer first, how many tasks are in each state and the longest chain. */
function Summary({ context, work, graph }: {
  context: WorkViewContext
  work: Work
  graph: WorkGraph
}): React.ReactElement {
  const { t } = useTranslation()
  const ranking = unblockRanking(graph)
  const statuses = graph.nodes.map((node) => taskStatus(node.task, context.snapshot, context.sessions).key)
  const path = longestPath(graph)

  return (
    <div className="grid items-start gap-6 @3xl:grid-cols-3">
      {ranking.length > 0 && (
        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="text-base font-semibold text-text-display">{t('work.progress.unblocks')}</h2>
          {ranking.map(({ question, blocks, behind }) => (
            <div key={question.id} className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
              <h3 className="break-words text-base font-semibold text-text-display">{question.text}</h3>
              <p className="text-sm text-text-secondary">
                {blocks.length === 0
                  ? t('work.progress.blocksNone')
                  : t('work.progress.blocks', { tasks: blocks.join(', ') })}
                {behind.length > 0 && ` ${t('work.progress.behind', { tasks: behind.join(', ') })}`}
              </p>
              <QuestionAnswers context={context} question={question} />
            </div>
          ))}
        </section>
      )}
      <section className={sectionClass}>
        <h2 className="text-base font-semibold text-text-display">{t('work.detail.taskCount', { count: graph.nodes.length })}</h2>
        <ul className="flex flex-col gap-1">
          {COUNTS.map(({ key, statuses: matching, tone, always }) => {
            const count = statuses.filter((status) => matching.includes(status)).length
            if (count === 0 && !always) return null
            return (
              <li key={key} className="flex items-baseline gap-3 text-base text-text-primary">
                <span className={`w-5 tabular-nums ${count > 0 ? tone : 'text-text-secondary'}`}>{count}</span>
                {t(`work.progress.counts.${key}`)}
              </li>
            )
          })}
        </ul>
      </section>
      {path.length >= 2 && (
        <section className={sectionClass}>
          <h2 className="text-base font-semibold text-text-display">{t('work.progress.longest')}</h2>
          <p className="break-words tabular-nums text-sm text-text-primary">{path.join(' → ')}</p>
          <p className="text-sm text-text-secondary">{t('work.progress.longestHint')}</p>
        </section>
      )}
    </div>
  )
}

function Selected({ context, work, graph, node, onClear }: {
  context: WorkViewContext
  work: Work
  graph: WorkGraph
  node: GraphNode
  onClear: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const { task } = node
  const status = taskStatus(task, context.snapshot, context.sessions)
  const nodesOf = (ids: readonly string[]) => graph.nodes.filter((candidate) => ids.includes(candidate.id))
  const open = work.phase === 'tasks' && !isTaskFinished(task)
  const questions = open ? openQuestionsOf(task.id, context.snapshot.questions) : []
  const waiting = open && task.stage === 'implement' ? pendingDependencies(task, context.snapshot.tasks) : []
  const needs = nodesOf(node.dependsOn)
  const unlocks = nodesOf(node.dependents)
  const receives = [
    work.design.status === 'approved' && work.design.contract ? t('work.progress.contract') : null,
    node.dependsOn.length > 0 ? t('work.progress.delivered', { tasks: node.dependsOn.join(', ') }) : null,
    t('work.progress.decisions'),
  ].filter((entry): entry is string => entry !== null)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <span className="tabular-nums text-sm text-text-secondary">{task.id}</span>
          <h2 className="min-w-0 break-words text-base font-semibold text-text-display">{task.title}</h2>
          <WorkspaceChip name={context.workspaceName(task.workspaceId)} />
          <span className={`text-sm ${workToneClass[status.tone]}`}>
            {t(`work.status.${status.key}`, { count: status.count, tasks: status.tasks })}
          </span>
        </div>
        <button type="button" className={workButtonClass.icon} aria-label={t('work.progress.clear')} title={t('work.progress.clear')} onClick={onClear}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          {waiting.length > 0 && (
            <>
              <button type="button" className={workButtonClass.secondary} disabled aria-describedby="work-task-waiting">
                {t('work.session.openAgent')}
              </button>
              <p id="work-task-waiting" className="text-sm text-text-secondary">
                {t('work.progress.availableWhen', { tasks: waiting.join(', ') })}
              </p>
            </>
          )}
          <TaskActions key={task.id} context={context} work={work} task={task} />
        </div>
      )}
      <div className="grid items-start gap-x-10 gap-y-6 border-t border-border pt-5 text-base @3xl:grid-cols-[minmax(0,110ch)_minmax(240px,1fr)]">
        <div className="min-w-0"><TaskDetailsBody task={task} /></div>
        <div className="flex min-w-0 flex-col gap-5">
          <section className={sectionClass}>
            <SectionLabel>{t('work.progress.needs')}</SectionLabel>
            {needs.length === 0 && questions.length === 0 && (
              <p className="text-base text-text-secondary">{t('work.progress.nothing')}</p>
            )}
            {needs.map((needed) => {
              const state = taskStatus(needed.task, context.snapshot, context.sessions)
              return (
                <div key={needed.id}>
                  <p className="break-words text-base text-text-primary">
                    <span className="tabular-nums text-sm">{needed.id}</span> {needed.task.title}
                  </p>
                  <p className={`text-sm ${workToneClass[state.tone]}`}>
                    {t(`work.status.${state.key}`, { count: state.count, tasks: state.tasks })}
                  </p>
                </div>
              )
            })}
            {questions.map((question) => (
              <div key={question.id} className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
                <h3 className="break-words text-base text-text-display">{question.text}</h3>
                <QuestionAnswers context={context} question={question} />
              </div>
            ))}
          </section>
          <section className={sectionClass}>
            <SectionLabel>{t('work.progress.unlocks')}</SectionLabel>
            {unlocks.length === 0 && <p className="text-base text-text-secondary">{t('work.progress.goesToDone')}</p>}
            {unlocks.map((next) => (
              <div key={next.id}>
                <p className="break-words text-base text-text-primary">
                  <span className="tabular-nums text-sm">{next.id}</span> {next.task.title}
                </p>
                <p className="text-sm text-text-secondary">{context.workspaceName(next.task.workspaceId)}</p>
              </div>
            ))}
          </section>
          {open && (
            <section className={sectionClass}>
              <SectionLabel>{t('work.progress.receive')}</SectionLabel>
              <ul className="flex flex-col gap-1 text-base text-text-primary">
                {receives.map((entry) => <li key={entry}>{entry}</li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

/** Under the graph: the selected task, or where the whole work stands. */
export function WorkProgressPanel({ context, work, graph, selected, onClear }: {
  context: WorkViewContext
  work: Work
  graph: WorkGraph
  selected: GraphNode | undefined
  onClear: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const closable = work.phase === 'tasks'
    && workStageOf(work, context.snapshot.tasks) === 'close'
    && graph.questions.length === 0
  return (
    <section
      aria-label={t(selected ? 'work.progress.taskLabel' : 'work.progress.summaryLabel')}
      className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto border-t border-border bg-bg-secondary px-6 py-5"
    >
      {work.phase === 'tasks' && <UndeliveredMessages context={context} workId={work.id} />}
      {closable && (
        <div className="flex flex-wrap items-center gap-3">
          <MarkDoneButton context={context} work={work} />
          <p className="text-sm text-text-secondary">{t('work.pending.closeBody')}</p>
        </div>
      )}
      {selected
        ? <Selected context={context} work={work} graph={graph} node={selected} onClear={onClear} />
        : <Summary context={context} work={work} graph={graph} />}
    </section>
  )
}
