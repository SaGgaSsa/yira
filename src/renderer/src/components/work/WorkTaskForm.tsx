import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WORK_LIMITS, isTaskFinished, type Work } from '@shared/work'
import { includeOf, splitLines } from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { workButtonClass, workFieldClass, type NewTaskDraft, type WorkViewContext } from './shared'

export function WorkTaskForm({ context, work, draft, onClose }: {
  context: WorkViewContext
  work: Work
  draft?: NewTaskDraft
  onClose: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const [workspaceId, setWorkspaceId] = useState(draft?.workspaceId ?? work.workspaceIds[0] ?? '')
  const [title, setTitle] = useState(draft?.title ?? '')
  const [description, setDescription] = useState(draft?.description ?? '')
  const [criteria, setCriteria] = useState(t('work.create.defaultCriteria'))
  const [dependsOn, setDependsOn] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const candidates = context.snapshot.tasks.filter((task) => task.workId === work.id && !isTaskFinished(task))

  const complete = Boolean(title.trim() && workspaceId) && splitLines(criteria).length > 0

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving || !complete) return
    setSaving(true)
    let created = false
    await context.run(async () => {
      await context.api.createTask({
        workId: work.id,
        workspaceId,
        title: title.trim(),
        description: description.trim(),
        criteria: splitLines(criteria),
        dependsOn,
      })
      created = true
      const pendingId = draft?.pendingId
      // The task takes the entry up, so it stops being pending.
      if (pendingId && !includeOf(context.snapshot, pendingId)) await context.api.includePending(work.id, [pendingId])
    })
    setSaving(false)
    // The form closes with the task created, even if the entry could not be included.
    if (created) onClose()
  }

  return (
    <form
      aria-label={t('work.task.newTitle')}
      className="flex shrink-0 flex-col gap-3 rounded-lg border border-border-visible bg-bg-secondary p-4"
      onSubmit={(event) => { void submit(event) }}
    >
      <h2 className="text-base font-semibold text-text-display">{t('work.task.newTitle')}</h2>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.task.title')}
        <input className={workFieldClass} value={title} maxLength={WORK_LIMITS.title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <div className="flex flex-col items-start gap-1 text-sm text-text-secondary">
        <span aria-hidden="true">{t('work.task.workspace')}</span>
        <SelectMenu
          ariaLabel={t('work.task.workspace')}
          value={workspaceId}
          options={work.workspaceIds.map((id) => ({ value: id, label: context.workspaceName(id) }))}
          onChange={setWorkspaceId}
        />
      </div>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.task.description')}
        <textarea className={workFieldClass} rows={3} value={description} maxLength={WORK_LIMITS.text} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {t('work.task.criteria')} ({t('work.task.criteriaHint')})
        <textarea className={workFieldClass} rows={3} value={criteria} onChange={(event) => setCriteria(event.target.value)} />
      </label>
      {candidates.length > 0 && (
        <fieldset className="flex flex-col gap-1 text-sm text-text-primary">
          <legend className="mb-1 text-text-secondary">{t('work.task.dependsOn')}</legend>
          {candidates.map((task) => (
            <label key={task.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={dependsOn.includes(task.id)}
                onChange={(event) => {
                  const { checked } = event.target
                  setDependsOn((current) => checked ? [...current, task.id] : current.filter((id) => id !== task.id))
                }}
              />
              <span className="min-w-0 break-words">{task.id}: {task.title}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className={workButtonClass.secondary} onClick={onClose}>{t('work.task.cancel')}</button>
        <button type="submit" className={workButtonClass.primary} disabled={saving || !complete}>
          {t('work.task.create')}
        </button>
      </div>
    </form>
  )
}
