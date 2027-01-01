import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isTaskFinished, isTaskStopped, pendingDependencies, type Work, type WorkTask } from '@shared/work'
import { liveWorkSessions } from '@/utils/workView'
import { SessionLauncher, askText, workButtonClass, type WorkViewContext } from './shared'

/** Description, criteria with their evidence and past rounds. The text size comes from the container. */
export function TaskDetailsBody({ task }: { task: WorkTask }): React.ReactElement {
  const { t } = useTranslation()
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
      {task.description && (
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
        <h3 className="font-semibold text-text-display">{t('work.task.criteriaEvidence')}</h3>
        {rows.length > 0 && (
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
        {task.evidence.length === 0 && <p>{t('work.task.noEvidence')}</p>}
      </section>
      {task.rounds.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold text-text-display">{t('work.task.checks')}</h3>
          {task.rounds.map((round, index) => {
            const stage = t(`work.stages.${round.stage}`)
            const key = !round.passed ? 'failedRound' : round.note ? 'passedRound' : 'passedRoundNoNote'
            return <p key={index} className="break-words">{t(`work.task.${key}`, { stage, note: round.note })}</p>
          })}
        </section>
      )}
    </div>
  )
}

export function TaskDetails({ task }: { task: WorkTask }): React.ReactElement {
  const { t } = useTranslation()
  const checking = task.stage === 'test' || task.stage === 'review'
  return (
    <details className="text-sm text-text-secondary" open={checking || undefined}>
      <summary className="cursor-pointer">{t('work.task.details')}</summary>
      <div className="mt-2 pb-2 text-base">
        <TaskDetailsBody task={task} />
      </div>
    </details>
  )
}

/** What the user can do with a task right now; nothing once it or its work is finished. */
export function TaskActions({ context, work, task }: {
  context: WorkViewContext
  work: Work
  task: WorkTask
}): React.ReactElement | null {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  if (work.phase !== 'tasks' || isTaskFinished(task)) return null

  const live = liveWorkSessions(context.snapshot, context.sessions, work.id, task.id)
  const current = live.find(({ record }) => record.stage === task.stage)
  const session = current ?? live[0]
  const stopped = isTaskStopped(task)
  const blocked = task.stage === 'implement' && pendingDependencies(task, context.snapshot.tasks).length > 0
  const checking = task.stage === 'test' || task.stage === 'review'

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    await context.run(action)
    setBusy(false)
  }
  const sendBack = async () => {
    const note = await askText(t('work.prompt.backTitle'), t('work.prompt.backMessage'), t('work.prompt.backConfirm'))
    if (note) await act(() => context.api.recordTaskResult(task.id, { passed: false, note }))
  }
  const discard = async () => {
    const title = t('work.prompt.discardTaskTitle', { id: task.id })
    const reason = await askText(title, t('work.prompt.discardTaskReason'))
    if (!reason) return
    const resumeWhen = await askText(title, t('work.prompt.discardTaskResume'), t('work.prompt.discard'))
    if (resumeWhen) await act(() => context.api.discardTask(task.id, reason, resumeWhen))
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {session && (
        <button
          type="button"
          className={workButtonClass.secondary}
          onClick={() => context.onOpenSession(session.record.workspaceId, session.record.tileId)}
        >
          {t('work.session.goTo')}
        </button>
      )}
      {!current && !stopped && !blocked && (
        <SessionLauncher
          context={context}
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
}
