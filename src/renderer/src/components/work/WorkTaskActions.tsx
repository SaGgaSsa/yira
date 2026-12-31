import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isTaskFinished, isTaskStopped, pendingDependencies, type Work, type WorkTask } from '@shared/work'
import { liveWorkSessions } from '@/utils/workView'
import { SessionLauncher, askText, workButtonClass, type WorkViewContext } from './shared'

/** Description, criteria with their evidence and past rounds. */
export function TaskDetails({ task }: { task: WorkTask }): React.ReactElement {
  const { t } = useTranslation()
  const checking = task.stage === 'test' || task.stage === 'review'
  // Evidence that matches no criterion is listed after the criteria.
  const extra = task.evidence.filter((entry) => !task.criteria.includes(entry.criterion))

  return (
    <details className="text-xs text-text-secondary" open={checking || undefined}>
      <summary className="cursor-pointer">{t('work.task.details')}</summary>
      <div className="mt-1.5 flex flex-col gap-2 border-l border-border-visible pl-3">
        {task.description && <p className="whitespace-pre-wrap break-words">{task.description}</p>}
        {task.criteria.length > 0 && (
          <ul aria-label={t('work.task.criteria')} className="flex flex-col gap-1">
            {task.criteria.map((criterion, index) => {
              const delivered = task.evidence.filter((entry) => entry.criterion === criterion)
              return (
                <li key={index}>
                  <p className="break-words text-text-primary">{criterion}</p>
                  {delivered.map((entry, position) => (
                    <p key={position} className="whitespace-pre-wrap break-words">{t('work.task.evidence')}: {entry.evidence}</p>
                  ))}
                </li>
              )
            })}
          </ul>
        )}
        {extra.map((entry, index) => (
          <p key={index} className="whitespace-pre-wrap break-words">
            <span className="text-text-primary">{entry.criterion}</span> {t('work.task.evidence')}: {entry.evidence}
          </p>
        ))}
        {task.evidence.length === 0 && <p>{t('work.task.noEvidence')}</p>}
        {task.rounds.map((round, index) => {
          const stage = t(`work.stages.${round.stage}`)
          const key = !round.passed ? 'failedRound' : round.note ? 'passedRound' : 'passedRoundNoNote'
          return <p key={index} className="break-words">{t(`work.task.${key}`, { stage, note: round.note })}</p>
        })}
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
            className={workButtonClass.secondary}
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
      <button type="button" className={workButtonClass.secondary} disabled={busy} onClick={() => { void discard() }}>
        {t('work.task.discard')}
      </button>
    </div>
  )
}
