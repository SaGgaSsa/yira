import React, { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  WORK_LIMITS,
  isCheckOver,
  isTaskFinished,
  isTaskStopped,
  pendingDependencies,
  type Work,
  type WorkTask,
} from '@shared/work'
import type { WorkBotStage } from '@shared/workBots'
import { liveWorkSessions } from '@/utils/workView'
import { SessionLauncher, askText, workButtonClass, workFieldClass, type WorkViewContext } from './shared'
import { WorkReportCard } from './WorkReport'
import { WorkTrials, trialRows } from './WorkTrials'

/** Description, criteria with their evidence and past rounds. The text size comes from the container. */
export function TaskDetailsBody({ task, work }: {
  task: WorkTask
  /** Given where its definition is already on screen, so it is not repeated. */
  work?: Work
}): React.ReactElement {
  const { t } = useTranslation()
  const sameCriteria = task.evidence.length === 0
    && work?.criteria.length === task.criteria.length
    && work.criteria.every((criterion, index) => criterion === task.criteria[index])
  // Evidence that matches no criterion is listed after the criteria.
  const extra = task.evidence.filter((entry) => !task.criteria.includes(entry.criterion))
  const rows = [
    ...task.criteria.map((criterion) => ({
      criterion,
      evidence: task.evidence.filter((entry) => entry.criterion === criterion),
    })),
    ...extra.map((entry) => ({ criterion: entry.criterion, evidence: [entry] })),
  ]

  return (
    <div className="flex flex-col gap-4 text-text-primary">
      {task.description && task.description !== work?.objective && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold text-text-display">{t('work.task.description')}</h3>
          <p className="whitespace-pre-wrap break-words">{task.description}</p>
        </section>
      )}
      {task.howToTry && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold text-text-display">{t('work.task.howToTry')}</h3>
          <p className="whitespace-pre-wrap break-words">{task.howToTry}</p>
        </section>
      )}
      <section className="flex flex-col gap-2">
        {!sameCriteria && <h3 className="font-semibold text-text-display">{t('work.task.criteriaEvidence')}</h3>}
        {!sameCriteria && rows.length > 0 && (
          <ul className="flex flex-col gap-3">
            {rows.map(({ criterion, evidence }, index) => (
              <li key={index} className="flex flex-col gap-1 border-l-2 border-border-visible pl-3">
                <p className="break-words font-medium text-text-display">{criterion}</p>
                {evidence.map((entry, position) => (
                  <p key={position} className="whitespace-pre-wrap break-words">
                    {entry.needsUser && <span className="text-warning">{t('work.task.needsUser')} </span>}
                    {entry.evidence}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
        {task.evidence.length === 0 && <p className="text-sm text-text-secondary">{t('work.task.noEvidence')}</p>}
      </section>
      {task.rounds.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold text-text-display">{t('work.task.checks')}</h3>
          {task.rounds.map((round, index) => {
            const stage = t(`work.stages.${round.stage}`)
            // A failed round can rely on the trials instead of a note.
            const key = !round.passed
              ? round.note ? 'failedRound' : 'failedRoundNoNote'
              : round.note ? 'passedRound' : 'passedRoundNoNote'
            return (
              <div key={index} className="break-words">
                <p>{t(`work.task.${key}`, { stage, note: round.note })}</p>
                {round.report && (
                  <ul className="list-disc pl-4">
                    {round.report.results.map((result, position) => (
                      <li key={position} className="whitespace-pre-wrap">
                        {t('work.task.roundResult', {
                          subject: result.subject,
                          outcome: t(`work.report.outcome.${result.outcome}`),
                          detail: result.detail,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
                {round.trials && (
                  <ul className="list-disc pl-4">
                    {round.trials.map((trial) => (
                      <li key={trial.environmentId} className="whitespace-pre-wrap">
                        {t('work.task.roundTrial', {
                          environment: trial.environmentName,
                          outcome: t(`work.trials.${trial.outcome}`),
                          detail: trial.detail,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}

/** Finished tasks fold theirs, so Done does not grow without end. */
export function TaskDetails({ work, task }: { work: Work; task: WorkTask }): React.ReactElement {
  const { t } = useTranslation()
  const body = <TaskDetailsBody work={work} task={task} />
  if (!isTaskFinished(task)) return <div className="text-base">{body}</div>
  return (
    <details className="text-sm text-text-secondary">
      <summary className="cursor-pointer">{t('work.task.details')}</summary>
      <div className="mt-2 pb-2 text-base">{body}</div>
    </details>
  )
}

/** What the user can do with a task right now; nothing once it or its work is finished. */
export function TaskActions({ context, work, task, leading }: {
  context: WorkViewContext
  work: Work
  task: WorkTask
  /** First in the row of actions. */
  leading?: React.ReactNode
}): React.ReactElement | null {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  // The note typed to send back a task whose trials already say what failed; null while that form is closed.
  const [note, setNote] = useState<string | null>(null)
  const noteId = useId()
  if (work.phase !== 'tasks' || isTaskFinished(task)) return null

  // The sessions of one environment have their own button in the list of environments.
  const live = liveWorkSessions(context.snapshot, context.sessions, work.id, task.id)
    .filter(({ record }) => record.environmentId === undefined)
  // A check that already reported is over: the next round starts in a new session.
  const current = live.find(({ record }) => record.stage === task.stage && !isCheckOver(task, record))
  const session = current ?? live[0]
  const stopped = isTaskStopped(task)
  const blocked = task.stage === 'implement' && pendingDependencies(task, context.snapshot.tasks).length > 0
  const checking = task.stage === 'test' || task.stage === 'review'
  const rows = task.stage === 'test' ? trialRows(context, work, task, t('work.environments.removed')) : []
  const running = rows.filter((row) => row.running).length
  const failedTrial = rows.some((row) => row.trial?.outcome === 'failed')
  const lastRound = task.rounds.at(-1)
  // The user may also send back a task whose report had no failure.
  const failedReport = task.stage === 'implement' && lastRound?.report?.results.some((result) => result.outcome === 'failed')
    ? lastRound.report
    : undefined
  const report = task.report ?? failedReport
  const waiting = task.report
    ? task.report.results.some((result) => result.outcome === 'not-tried') ? 'notTried' : 'nothingBlocking'
    : null

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    await context.run(action)
    setBusy(false)
  }
  const record = (reason: string) => act(async () => {
    await context.api.recordTaskResult(task.id, { passed: false, note: reason })
    setNote(null)
  })
  const sendBack = async () => {
    // The dialog requires a text, so an optional note is asked in the row.
    if (failedTrial) {
      setNote('')
      return
    }
    const reason = await askText(t('work.prompt.backTitle'), t('work.prompt.backMessage'), t('work.prompt.backConfirm'))
    if (reason) await record(reason)
  }
  const discard = async () => {
    const title = t('work.prompt.discardTaskTitle', { id: task.id })
    const reason = await askText(title, t('work.prompt.discardTaskReason'))
    if (!reason) return
    const resumeWhen = await askText(title, t('work.prompt.discardTaskResume'), t('work.prompt.discard'))
    if (resumeWhen) await act(() => context.api.discardTask(task.id, reason, resumeWhen))
  }

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {leading}
      {session && (
        <button
          type="button"
          className={workButtonClass.secondary}
          onClick={() => context.onOpenSession(session.record.workspaceId, session.record.tileId)}
        >
          {t('work.session.goTo')}
        </button>
      )}
      {rows.length === 0 && !current && !stopped && !blocked && (
        <SessionLauncher
          key={task.stage}
          context={context}
          work={work}
          stage={task.stage as WorkBotStage}
          workspaceId={task.workspaceId}
          input={{ workId: work.id, taskId: task.id }}
          label={t('work.session.openAgent')}
          allowWorktree={task.stage === 'implement'}
        />
      )}
      {checking && (
        <>
          <button
            type="button"
            className={workButtonClass.primary}
            disabled={busy}
            onClick={() => { void act(() => context.api.recordTaskResult(task.id, { passed: true, note: '' })) }}
          >
            {t('work.task.pass')}
          </button>
          <button type="button" className={workButtonClass.secondary} disabled={busy} onClick={() => { void sendBack() }}>
            {t('work.task.sendBack')}
          </button>
          {waiting && <span className="text-sm text-text-secondary">{t(`work.report.${waiting}`)}</span>}
        </>
      )}
      {stopped && (
        <button
          type="button"
          className={workButtonClass.secondary}
          disabled={busy}
          onClick={() => { void act(() => context.api.resumeTask(task.id)) }}
        >
          {t('work.task.resume')}
        </button>
      )}
      <button type="button" className={workButtonClass.danger} disabled={busy} onClick={() => { void discard() }}>
        {t('work.task.discard')}
      </button>
    </div>
  )
  if (rows.length === 0 && !report) return actions

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      {actions}
      {failedReport && (
        <p className="text-sm text-text-secondary">{t(stopped ? 'work.report.stopped' : 'work.report.wentBack')}</p>
      )}
      {report && <WorkReportCard context={context} report={report} />}
      {running > 0 && <p className="text-sm text-warning">{t('work.trials.stillRunning', { count: running })}</p>}
      {note !== null && failedTrial && (
        <div className="flex flex-col items-start gap-2">
          <label htmlFor={noteId} className="text-sm text-text-secondary">{t('work.trials.note')}</label>
          <textarea
            id={noteId}
            className={workFieldClass}
            rows={3}
            autoFocus
            value={note}
            maxLength={WORK_LIMITS.text}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={workButtonClass.secondary} disabled={busy} onClick={() => { void record(note.trim()) }}>
              {t('work.prompt.backConfirm')}
            </button>
            <button type="button" className={workButtonClass.secondary} onClick={() => setNote(null)}>
              {t('work.task.cancel')}
            </button>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <WorkTrials context={context} work={work} task={task} rows={rows} hasPlainSession={current !== undefined} />
      )}
    </div>
  )
}
