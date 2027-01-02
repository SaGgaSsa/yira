import React from 'react'
import { useTranslation } from 'react-i18next'
import { openQuestionsOf, type Work, type WorkTask } from '@shared/work'
import { taskStatus } from '@/utils/workView'
import { WorkspaceChip, workButtonClass, workToneClass, type WorkViewContext } from './shared'
import { TaskActions, TaskDetails } from './WorkTaskActions'

export function WorkTaskRow({ context, work, task, onAnswer }: {
  context: WorkViewContext
  work: Work
  task: WorkTask
  /** Goes where the questions of the task are answered. */
  onAnswer: (taskId: string) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const status = taskStatus(task, context.snapshot, context.sessions)
  const questions = work.phase === 'tasks' ? openQuestionsOf(task.id, context.snapshot.questions).length : 0

  return (
    <div
      className={`flex flex-col gap-3 rounded-lg border bg-bg-secondary p-4 ${
        status.tone === 'warning' ? 'border-warning/40' : 'border-border-subtle'
      }`}
      data-work-task={task.id}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words text-base font-semibold text-text-display">{task.title}</span>
        <span className="shrink-0 tabular-nums text-sm text-text-secondary">{task.id}</span>
        <WorkspaceChip name={context.workspaceName(task.workspaceId)} />
        <span className={`text-sm ${workToneClass[status.tone]}`}>
          {t(`work.status.${status.key}`, { count: status.count, tasks: status.tasks })}
        </span>
      </div>
      <TaskActions
        context={context}
        work={work}
        task={task}
        leading={questions > 0 && (
          <button type="button" className={workButtonClass.warning} onClick={() => onAnswer(task.id)}>
            {t('work.task.answer', { count: questions })}
          </button>
        )}
      />
      <TaskDetails work={work} task={task} />
    </div>
  )
}
