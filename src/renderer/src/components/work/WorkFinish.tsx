import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Work } from '@shared/work'
import { SectionLabel, WorkPageHeader, WorkspaceChip, workButtonClass, type WorkViewContext } from './shared'

/** Finishes a work with pending entries: the user says which ones were done. */
export function WorkFinish({ context, work }: {
  context: WorkViewContext
  work: Work
}): React.ReactElement {
  const { t } = useTranslation()
  /** What the user marked or unmarked; the rest follows what the tasks reported. */
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const includes = context.snapshot.includes.filter((include) => include.workId === work.id && !include.doneAt)
  const entries = [...context.snapshot.decisions, ...context.snapshot.notDone]
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  const isDone = (include: (typeof includes)[number]) => choices[include.entryId] ?? include.reportedBy !== undefined
  const back = () => context.openWork(work.id)

  const finish = async () => {
    setSaving(true)
    const done = includes.filter(isDone).map((include) => include.entryId)
    const closed = await context.run(() => context.api.closeWork(work.id, done))
    setSaving(false)
    if (closed) back()
  }

  return (
    <>
      <WorkPageHeader onBack={back} title={t('work.pending.closeTitle', { title: work.title })} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[61rem] flex-col gap-4 px-6 py-6">
          <div className="flex flex-wrap items-center gap-3">
            {work.workspaceIds.map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
            {tasks.length > 0 && (
              <span className="text-sm text-success">
                {t('work.list.progress', { done: tasks.filter((task) => task.stage === 'done').length, total: tasks.length })}
              </span>
            )}
          </div>
          <section className="flex flex-col gap-4 rounded-xl border border-border-visible bg-bg-secondary px-6 py-5">
            <div>
              <SectionLabel>{t('work.finish.question')}</SectionLabel>
              <p className="text-sm text-text-secondary">{t('work.finish.hint')}</p>
            </div>
            <ul className="rounded-lg border border-border-visible bg-bg-primary">
              {includes.map((include) => (
                <li key={include.entryId} className="border-t border-border first:border-t-0">
                  <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      checked={isDone(include)}
                      onChange={(event) => {
                        const { checked } = event.target
                        setChoices((current) => ({ ...current, [include.entryId]: checked }))
                      }}
                    />
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="break-words text-base text-text-display">
                        {entries.find((entry) => entry.id === include.entryId)?.what}
                      </span>
                      <span className="text-sm text-text-secondary">
                        {include.reportedBy
                          ? t('work.finish.reported', { task: include.reportedBy })
                          : t('work.finish.notReported')}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={workButtonClass.secondary} onClick={back}>{t('work.decisions.cancel')}</button>
              <button type="button" className={workButtonClass.primary} disabled={saving} onClick={() => { void finish() }}>
                {t('work.detail.closeWork')}
              </button>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
