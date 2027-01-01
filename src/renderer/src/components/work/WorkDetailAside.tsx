import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectMenu } from '../SelectMenu'
import { WORK_LIMITS, workStageOf, type Work } from '@shared/work'
import { useQuestionSource } from './WorkPendingList'
import {
  DiscardWorkButton,
  MarkDoneButton,
  QuestionAnswers,
  UndeliveredMessages,
  WorkspaceChip,
  workButtonClass,
  type WorkViewContext,
} from './shared'
import { WorkEnvironments } from './WorkEnvironments'

export function WorkDetailAside({ context, work, onAddTask }: {
  context: WorkViewContext
  work: Work
  onAddTask: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const questionSource = useQuestionSource(context)
  const [extra, setExtra] = useState('')
  const active = work.phase === 'tasks'
  const questions = context.snapshot.questions.filter((question) => question.workId === work.id && question.answer === undefined)
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  const others = context.workspaces.filter((workspace) => !work.workspaceIds.includes(workspace.id))
  const finished = workStageOf(work, context.snapshot.tasks) === 'close'
  const closable = finished && questions.length === 0

  const addWorkspace = async () => {
    const workspaceIds = [...work.workspaceIds, extra]
    if (await context.run(() => context.api.updateWork(work.id, { workspaceIds }))) setExtra('')
  }
  return (
    <>
      {active && questions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-warning">{t('work.detail.questions', { count: questions.length })}</h2>
          {questions.map((question) => (
            <div key={question.id} className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
              <h3 className="break-words text-base font-semibold text-text-display">{question.text}</h3>
              {question.context && <p className="break-words text-sm text-text-secondary">{question.context}</p>}
              <p className="text-sm text-text-secondary">{questionSource(question)}</p>
              <QuestionAnswers context={context} question={question} />
            </div>
          ))}
        </section>
      )}
      {active && <UndeliveredMessages context={context} workId={work.id} />}
      <section className="flex flex-col items-start gap-3">
        <h2 className="text-base font-semibold text-text-display">{t('work.detail.workspaces')}</h2>
        <ul className="flex w-full flex-col gap-2">
          {work.workspaceIds.map((id) => (
            <li key={id} className="flex items-center justify-between gap-2">
              <WorkspaceChip name={context.workspaceName(id)} />
              <span className="text-sm text-text-secondary">
                {t('work.detail.taskCount', { count: tasks.filter((task) => task.workspaceId === id).length })}
              </span>
            </li>
          ))}
        </ul>
        {active && others.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <SelectMenu
              ariaLabel={t('work.detail.workspaces')}
              placeholder={t('work.detail.chooseWorkspace')}
              value={extra}
              options={others.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={setExtra}
            />
            <button type="button" className={workButtonClass.secondary} disabled={!extra} onClick={() => { void addWorkspace() }}>
              {t('work.detail.addWorkspace')}
            </button>
          </div>
        )}
      </section>
      <WorkEnvironments context={context} work={work} />
      {active && (
        <section aria-label={t('work.detail.actions')} className="flex flex-col items-start gap-3 border-t border-border pt-4">
          <button type="button" className={workButtonClass.secondary} onClick={onAddTask}>{t('work.detail.addTask')}</button>
          <MarkDoneButton context={context} work={work} disabled={!closable} describedBy={closable ? undefined : 'work-close-blocker'} />
          {!closable && (
            <p id="work-close-blocker" className="text-sm text-text-secondary">
              {t(finished ? 'work.detail.closeBlockedQuestions' : 'work.detail.closeBlocked')}
            </p>
          )}
          <DiscardWorkButton context={context} workId={work.id} />
          <p className="text-sm text-text-secondary">{t('work.detail.failedRounds', { count: WORK_LIMITS.failedRounds })}</p>
        </section>
      )}
    </>
  )
}
