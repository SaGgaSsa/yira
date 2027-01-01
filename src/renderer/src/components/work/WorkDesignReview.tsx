import React from 'react'
import { useTranslation } from 'react-i18next'
import type { Work, WorkTaskData } from '@shared/work'
import { approvalBlocker, liveWorkSessions } from '@/utils/workView'
import { CreateWorkButton, DecisionActions, IncludedEntries } from './entries'
import {
  DiscardWorkButton,
  QuestionAnswers,
  SectionLabel,
  SessionLauncher,
  UndeliveredMessages,
  WorkPageHeader,
  WorkPageLayout,
  WorkspaceChip,
  askText,
  workButtonClass,
  type WorkViewContext,
} from './shared'
import { WorkBotsSection } from './WorkDetailAside'
import { WorkEnvironments, environmentName } from './WorkEnvironments'
import { WorkImages } from './WorkImages'

/** What the design found for a task in each environment of the work. */
function TaskData({ context, work, data }: {
  context: WorkViewContext
  work: Work
  data: readonly WorkTaskData[]
}): React.ReactElement | null {
  const { t } = useTranslation()
  // The work may have dropped one since the design reported on it.
  const ids = [...new Set([...(work.environmentIds ?? []), ...data.map((entry) => entry.environmentId)])]
  if (ids.length === 0 || (!context.dbxEnabled && data.length === 0)) return null

  return (
    <ul className="mt-1.5 flex flex-col gap-1">
      {ids.map((id) => {
        const found = data.find((entry) => entry.environmentId === id)
        const state = found ? (found.found ? 'hasData' : 'noData') : 'notReported'
        return (
          <li key={id} className="flex flex-wrap items-baseline gap-x-3 text-base" data-work-data={id}>
            <span className="w-28 shrink-0 break-words text-sm text-text-secondary">{environmentName(context, id, t('work.environments.removed'))}</span>
            <p className={`min-w-0 flex-[1_1_240px] break-words ${found?.found ? 'text-text-primary' : 'text-text-secondary'}`}>
              <span className="font-semibold">{t(`work.environments.${state}`)}</span>
              {found && `: ${found.detail}`}
            </p>
          </li>
        )
      })}
    </ul>
  )
}

export function WorkDesignReview({ context, work }: {
  context: WorkViewContext
  work: Work
}): React.ReactElement {
  const { t } = useTranslation()
  const { design } = work
  const blocker = approvalBlocker(work, context.snapshot.questions)
  const session = liveWorkSessions(context.snapshot, context.sessions, work.id)[0]
  const questions = context.snapshot.questions.filter((question) => question.workId === work.id && question.answer === undefined)
  const decisions = context.snapshot.decisions.filter((decision) => (
    decision.workId === work.id && decision.stage === 'design' && decision.state !== 'replaced'
  ))
  const unreviewed = decisions.filter((decision) => decision.state === 'to-review').length
  const leftOut = context.snapshot.notDone.filter((entry) => entry.workId === work.id)

  const requestChanges = async () => {
    const feedback = await askText(
      t('work.prompt.changesTitle'),
      t('work.prompt.changesMessage'),
      t('work.prompt.changesConfirm'),
    )
    if (feedback) await context.run(() => context.api.requestDesignChanges(work.id, feedback))
  }

  const sessionControl = session ? (
    <button
      type="button"
      className={`${workButtonClass.secondary} self-start`}
      onClick={() => context.onOpenSession(session.record.workspaceId, session.record.tileId)}
    >
      {t('work.session.goTo')}
    </button>
  ) : (
    <SessionLauncher
      context={context}
      work={work}
      stage="design"
      workspaceId={work.workspaceIds[0]}
      input={{ workId: work.id }}
      label={t('work.session.openDesign')}
      primary
    />
  )

  const aside = (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-text-display">{t('work.design.approvalTitle')}</h2>
        {blocker && <p id="work-approve-blocker" className="text-sm text-warning">{t(`work.design.${blocker}`)}</p>}
        {!blocker && unreviewed > 0 && (
          <p className="text-sm text-text-secondary">{t('work.design.approveAccepts', { count: unreviewed })}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={workButtonClass.primary}
            disabled={blocker !== null}
            aria-describedby={blocker ? 'work-approve-blocker' : undefined}
            onClick={() => { void context.run(() => context.api.approveDesign(work.id)) }}
          >
            {t('work.design.approve')}
          </button>
          <button
            type="button"
            className={workButtonClass.secondary}
            disabled={design.status !== 'submitted'}
            onClick={() => { void requestChanges() }}
          >
            {t('work.design.requestChanges')}
          </button>
        </div>
        {design.status === 'submitted' && sessionControl}
      </section>
      {questions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-warning">{t('work.detail.questions', { count: questions.length })}</h2>
          {questions.map((question) => (
            <div key={question.id} className="flex flex-col gap-2 rounded-lg border border-warning/40 p-3">
              <h3 className="text-base font-semibold text-text-display">{question.text}</h3>
              {question.context && <p className="text-sm text-text-secondary">{question.context}</p>}
              <QuestionAnswers context={context} question={question} />
            </div>
          ))}
        </section>
      )}
      <UndeliveredMessages context={context} workId={work.id} />
      <WorkEnvironments context={context} work={work} />
      <WorkBotsSection context={context} work={work} />
      <section className="flex flex-col gap-2 border-t border-border pt-4">
        <SectionLabel>{t('work.design.asked')}</SectionLabel>
        <p className="whitespace-pre-wrap break-words text-base text-text-primary">{work.objective}</p>
        <WorkImages context={context} work={work} />
        <ul className="list-disc pl-4 text-base text-text-primary">
          {work.criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}
        </ul>
        {context.snapshot.includes.some((include) => include.workId === work.id) && (
          <>
            <h3 className="text-base font-semibold text-text-display">{t('work.backlog.title')}</h3>
            <IncludedEntries context={context} workId={work.id} />
          </>
        )}
      </section>
      <div className="mt-auto flex justify-end">
        <DiscardWorkButton context={context} workId={work.id} />
      </div>
    </>
  )

  return (
    <WorkPageLayout
      header={(
        <WorkPageHeader
          onBack={context.openList}
          title={work.title}
          details={work.workspaceIds.map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
        >
          <span className="text-sm text-warning">{t('work.stageOf', { stage: t('work.stages.design'), number: 2 })}</span>
        </WorkPageHeader>
      )}
      aside={aside}
      asideLabel={t('work.design.approvalTitle')}
    >
      <p className="text-base text-text-secondary">{t('work.design.intro')}</p>

      {design.missingWorkspaces.map((missing) => {
        const workspace = context.workspaceName(missing.workspaceId)
        if (missing.resolution) {
          return (
            <p key={missing.workspaceId} className="text-sm text-text-secondary">
              {t(missing.resolution === 'added' ? 'work.design.added' : 'work.design.leftOut', { workspace })}
            </p>
          )
        }
        const resolve = (resolution: 'added' | 'left-out') => {
          void context.run(() => context.api.resolveMissingWorkspace(work.id, missing.workspaceId, resolution))
        }
        return (
          <section key={missing.workspaceId} className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3">
            <div className="min-w-0 flex-[1_1_280px]">
              <h2 className="text-base font-semibold text-text-display">{t('work.design.missingTitle', { workspace })}</h2>
              <p className="text-sm text-text-secondary">{missing.reason}</p>
            </div>
            <button type="button" className={workButtonClass.secondary} onClick={() => resolve('added')}>
              {t('work.design.addWorkspace', { workspace })}
            </button>
            <button type="button" className={workButtonClass.secondary} onClick={() => resolve('left-out')}>
              {t('work.design.leaveOut')}
            </button>
          </section>
        )
      })}

      {design.status !== 'submitted' && (
        <section className="flex flex-col items-start gap-3 rounded-lg border border-border-visible bg-bg-secondary p-4">
          <p className="whitespace-pre-wrap text-base text-text-primary">
            {design.status === 'changes-requested'
              ? t('work.design.changesRequested', { feedback: design.feedback ?? '' })
              : t('work.design.waiting')}
          </p>
          {sessionControl}
        </section>
      )}

      {design.summary && (
        <section className="flex flex-col gap-2">
          <SectionLabel>{t('work.design.summary')}</SectionLabel>
          <p className="whitespace-pre-wrap break-words text-base text-text-primary">{design.summary}</p>
        </section>
      )}
      {design.contract && (
        <section className="flex flex-col gap-2">
          <SectionLabel>{t('work.design.contract')}</SectionLabel>
          <div className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-bg-secondary p-4 font-mono text-sm text-text-primary">
            {design.contract}
          </div>
        </section>
      )}

      {design.tasks.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionLabel>{t('work.design.tasks')}</SectionLabel>
          <ul>
            {design.tasks.map((task) => (
              <li key={task.number} className="border-t border-border py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-14 shrink-0 tabular-nums text-sm text-text-secondary">{work.key}-{task.number}</span>
                  <WorkspaceChip name={context.workspaceName(task.workspaceId)} />
                  <span className="min-w-0 flex-1 break-words text-base text-text-display">{task.title}</span>
                  <span className="text-sm text-text-secondary">
                    {task.dependsOn.length === 0
                      ? t('work.status.ready')
                      : t('work.status.waitingTasks', { tasks: task.dependsOn.map((number) => `${work.key}-${number}`).join(', ') })}
                  </span>
                </div>
                <TaskData context={context} work={work} data={task.data ?? []} />
                <details className="mt-1 text-base text-text-secondary">
                  <summary className="cursor-pointer">{t('work.task.criteria')}</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words">{task.description}</p>
                  <ul className="list-disc pl-4">
                    {task.criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      {decisions.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionLabel>{t('work.design.decisions')}</SectionLabel>
          <ul>
            {decisions.map((decision) => (
              <li key={decision.id} className="flex flex-wrap items-baseline gap-3 border-t border-border py-2">
                <div className="min-w-0 flex-[1_1_280px]">
                  <h3 className="break-words text-base text-text-display">{decision.what}</h3>
                  <p className="break-words text-sm text-text-secondary">
                    {decision.why}
                    {decision.ifWrong && `${decision.why ? ' · ' : ''}${t('work.decisions.ifWrong')}: ${decision.ifWrong}`}
                  </p>
                </div>
                <DecisionActions context={context} decision={decision} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {leftOut.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionLabel>{t('work.design.leftOutSection')}</SectionLabel>
          <ul>
            {leftOut.map((entry) => (
              <li key={entry.id} className="border-t border-border py-2">
                <h3 className="break-words text-base text-text-display">{entry.what}</h3>
                <p className="break-words text-sm text-text-secondary">
                  {entry.dismissedAt !== undefined && `${t('work.decisions.dismissed')} · `}
                  {t('work.decisions.reason')}: {entry.reason} · {t('work.decisions.resumeWhen')}: {entry.resumeWhen}
                </p>
                <CreateWorkButton context={context} entry={entry} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </WorkPageLayout>
  )
}
