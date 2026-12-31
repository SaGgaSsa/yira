import React from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkMessage, WorkPending, WorkQuestion } from '@shared/work'
import { QuestionAnswers, UndeliveredMessage, workButtonClass, type WorkViewContext } from './shared'

function pendingKey(pending: WorkPending): string {
  if (pending.kind === 'question') return pending.question.id
  if (pending.kind === 'task-check' || pending.kind === 'task-stopped') return pending.task.id
  return `${pending.kind}-${pending.workId}`
}

/** Says which tasks a question stops, or that the design session asked it. */
export function useQuestionSource(context: WorkViewContext): (question: WorkQuestion) => string {
  const { t } = useTranslation()
  return (question) => {
    if (question.taskIds.length === 0) return t('work.pending.fromDesign')
    const tasks = question.taskIds.map((id) => {
      const task = context.snapshot.tasks.find((candidate) => candidate.id === id)
      return task ? t('work.pending.taskIn', { id, workspace: context.workspaceName(task.workspaceId) }) : id
    })
    return t('work.pending.blocks', { tasks: tasks.join(', ') })
  }
}

export function WorkPendingList({ context, pending, undelivered }: {
  context: WorkViewContext
  pending: readonly WorkPending[]
  undelivered: readonly WorkMessage[]
}): React.ReactElement | null {
  const { t } = useTranslation()
  const questionSource = useQuestionSource(context)
  const count = pending.length + undelivered.length
  if (count === 0) return null

  const describe = (item: WorkPending): { title: string; body: string; action?: string } => {
    const work = context.snapshot.works.find((candidate) => candidate.id === item.workId)
    const title = work?.title ?? ''
    switch (item.kind) {
      case 'question':
        return {
          title: item.question.text,
          body: [title, item.question.context, questionSource(item.question)].filter(Boolean).join(' · '),
        }
      case 'design':
        return { title: t('work.pending.designTitle', { title }), body: t('work.pending.designBody'), action: 'seeDesign' }
      case 'task-check':
        return {
          title: `${item.task.id}: ${item.task.title}`,
          body: [
            context.workspaceName(item.task.workspaceId),
            t(item.task.stage === 'test' ? 'work.pending.testBody' : 'work.pending.reviewBody'),
          ].join(' · '),
          action: 'seeTask',
        }
      case 'task-stopped':
        return {
          title: `${item.task.id}: ${item.task.title}`,
          body: [
            context.workspaceName(item.task.workspaceId),
            t('work.pending.stoppedBody', { count: item.task.failedRounds }),
          ].join(' · '),
          action: 'seeTask',
        }
      case 'close':
        return { title: t('work.pending.closeTitle', { title }), body: t('work.pending.closeBody'), action: 'seeWork' }
    }
  }

  const heading = t('work.pending.title', { count })
  return (
    <section aria-label={heading} className="shrink-0 overflow-hidden rounded-xl border border-warning/40 bg-warning/5">
      <h2 className="px-4 py-2 text-base font-semibold text-warning">{heading}</h2>
      <ul>
        {pending.map((item) => {
          const { title, body, action } = describe(item)
          return (
            <li key={pendingKey(item)} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border px-4 py-2.5">
              <div className="min-w-0 max-w-full flex-[1_1_320px]">
                <h3 className="break-words text-base font-semibold text-text-display">{title}</h3>
                <p className="break-words text-sm text-text-secondary">{body}</p>
              </div>
              {item.kind === 'question' ? (
                <QuestionAnswers context={context} question={item.question} />
              ) : (
                <button type="button" className={workButtonClass.secondary} onClick={() => context.openWork(item.workId, 'task' in item ? { taskId: item.task.id } : undefined)}>
                  {t(`work.pending.${action}`)}
                </button>
              )}
            </li>
          )
        })}
        {undelivered.map((message) => (
          <li key={message.id} className="border-t border-border px-4 py-2.5">
            <UndeliveredMessage context={context} message={message} />
          </li>
        ))}
      </ul>
    </section>
  )
}
