import React from 'react'
import { useTranslation } from 'react-i18next'
import type { Work, WorkTask } from '@shared/work'
import { taskStatus } from '@/utils/workView'
import { WorkspaceChip, workToneClass, type WorkViewContext } from './shared'
import { TaskActions, TaskDetails } from './WorkTaskActions'

export function WorkTaskRow({ context, work, task }: {
  context: WorkViewContext
  work: Work
  task: WorkTask
}): React.ReactElement {
  const { t } = useTranslation()
  const status = taskStatus(task, context.snapshot, context.sessions)

  return (
    <div className="flex flex-col gap-1.5" data-work-task={task.id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 tabular-nums text-sm text-text-secondary">{task.id}</span>
        <WorkspaceChip name={context.workspaceName(task.workspaceId)} />
        <span className="min-w-0 flex-[1_1_160px] break-words text-base text-text-display">{task.title}</span>
        <span className={`text-sm ${workToneClass[status.tone]}`}>
          {t(`work.status.${status.key}`, { count: status.count, tasks: status.tasks })}
        </span>
      </div>
      <TaskActions context={context} work={work} task={task} />
      <TaskDetails task={task} />
    </div>
  )
}
