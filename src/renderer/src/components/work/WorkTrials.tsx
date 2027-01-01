import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { environmentsForWorkspaces } from '@shared/environments'
import type { AgentSessionCreateResult } from '@shared/types'
import type { Work, WorkTask, WorkTaskData, WorkTrial } from '@shared/work'
import { errorText, liveWorkSessions, type LiveWorkSession } from '@/utils/workView'
import { environmentName } from './WorkEnvironments'
import { useProviderChoice, workButtonClass, type WorkViewContext } from './shared'

export interface TrialRow {
  id: string
  name: string
  /** False when it cannot be chosen anymore: it was removed or left the workspace. */
  offered: boolean
  data?: WorkTaskData
  trial?: WorkTrial
  session?: LiveWorkSession
  /** Its latest session has not reported yet. */
  running: boolean
}

const OUTCOME_DOT: Record<WorkTrial['outcome'], string> = {
  passed: 'bg-success',
  failed: 'bg-danger',
  'not-tried': 'bg-warning',
}

/** Every environment the task can be tried in, plus the ones that already have a result or a session. */
export function trialRows(
  context: WorkViewContext,
  work: Work,
  task: WorkTask,
  removedLabel: string,
): TrialRow[] {
  const offered = environmentsForWorkspaces(context.environments, [task.workspaceId]).map(({ id }) => id)
  // A session opened before the last round tests an earlier submission and cannot report anymore.
  const since = task.rounds.at(-1)?.at ?? ''
  const sessions = liveWorkSessions(context.snapshot, context.sessions, work.id, task.id)
    .filter(({ record }) => record.stage === 'test' && record.environmentId !== undefined && record.openedAt >= since)
  const trials = task.trials ?? []
  const ids = new Set([
    ...offered,
    ...trials.map((trial) => trial.environmentId),
    ...sessions.map(({ record }) => record.environmentId!),
  ])

  return [...ids].map((id) => {
    const trial = trials.find((candidate) => candidate.environmentId === id)
    // Latest first, so this is the one that counts.
    const session = sessions.find(({ record }) => record.environmentId === id)
    return {
      id,
      name: environmentName(context, id, trial?.environmentName ?? removedLabel),
      offered: offered.includes(id),
      data: task.data?.find((entry) => entry.environmentId === id),
      trial,
      session,
      running: session !== undefined && (!trial || session.record.openedAt > trial.at),
    }
  })
}

/** Marked until the user chooses: untested ones with data, else untested ones of the work. */
function suggestedIds(rows: readonly TrialRow[], work: Work): string[] {
  const untested = rows.filter((row) => row.offered && !row.trial && !row.running)
  const withData = untested.filter((row) => row.data?.found)
  const suggested = withData.length > 0 ? withData : untested.filter((row) => work.environmentIds?.includes(row.id))
  return suggested.map((row) => row.id)
}

function TrialState({ row }: { row: TrialRow }): React.ReactElement {
  const { t } = useTranslation()
  const state = row.running ? 'running' : row.trial?.outcome ?? 'untried'
  const dot = row.running ? 'bg-accent' : row.trial ? OUTCOME_DOT[row.trial.outcome] : 'bg-border-visible'
  return (
    <span className="flex items-center gap-1.5 text-sm text-text-secondary">
      <span className={`size-1.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      {t(`work.trials.${state}`)}
    </span>
  )
}

/** Tries a task against several environments, one isolated agent each, and shows what every one gave. */
export function WorkTrials({ context, work, task, rows, hasPlainSession }: {
  context: WorkViewContext
  work: Work
  task: WorkTask
  rows: readonly TrialRow[]
  /** A test without environment is already open. */
  hasPlainSession: boolean
}): React.ReactElement {
  const { t } = useTranslation()
  const { provider, menu } = useProviderChoice(context)
  const [marks, setMarks] = useState<readonly string[] | null>(null)
  const [opening, setOpening] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const marked = marks ?? suggestedIds(rows, work)
  const chosen = rows.filter((row) => row.offered && !row.running && marked.includes(row.id)).map((row) => row.id)
  const noProvider = context.providers.length === 0
  const blocker = noProvider ? 'work.session.noProvider' : chosen.length === 0 ? 'work.trials.chooseSome' : null
  const blockerId = `work-trials-blocker-${task.id}`
  const input = { workId: work.id, taskId: task.id, provider }

  const openMarked = async () => {
    setOpening(true)
    setErrors({})
    const failed: string[] = []
    let last: AgentSessionCreateResult | undefined
    // One after another, and a failure does not stop the rest.
    for (const environmentId of chosen) {
      try {
        last = await context.api.openSession({ ...input, environmentId })
      } catch (failure) {
        failed.push(environmentId)
        setErrors((current) => ({ ...current, [environmentId]: errorText(failure) }))
      }
    }
    setMarks(failed)
    setOpening(false)
    // With several, the view stays here instead of jumping between sessions.
    if (chosen.length === 1 && last) context.onOpenSession(last.workspaceId, last.tileId)
  }
  const openPlain = async () => {
    setOpening(true)
    await context.run(async () => {
      const result = await context.api.openSession(input)
      context.onOpenSession(result.workspaceId, result.tileId)
    })
    setOpening(false)
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold text-text-display">{t('work.trials.title')}</h3>
      {rows.some((row) => row.trial?.outcome === 'failed') && (
        <p className="text-sm text-text-secondary">{t('work.trials.oneFix')}</p>
      )}
      <div className="overflow-hidden rounded-lg border border-border-visible bg-bg-secondary">
        <ul aria-label={t('work.trials.title')}>
          {rows.map((row) => {
            const id = `work-trial-${task.id}-${row.id}`
            return (
              <li key={row.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-border px-4 py-3" data-work-trial={row.id}>
                <div className="flex w-44 shrink-0 items-start gap-3">
                  {row.offered ? (
                    <input
                      id={id}
                      type="checkbox"
                      className="mt-1 focus-visible:outline-2 focus-visible:outline-accent"
                      checked={!row.running && marked.includes(row.id)}
                      disabled={opening || row.running}
                      onChange={(event) => setMarks(event.target.checked
                        ? [...marked, row.id]
                        : marked.filter((candidate) => candidate !== row.id))}
                    />
                  ) : <span className="w-[13px] shrink-0" />}
                  <div className="min-w-0">
                    <label htmlFor={row.offered ? id : undefined} className="block break-words text-base font-semibold text-text-display">
                      {row.name}
                    </label>
                    <TrialState row={row} />
                  </div>
                </div>
                <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1 break-words text-sm">
                  {row.trial && <p className="whitespace-pre-wrap text-base text-text-primary">{row.trial.detail}</p>}
                  {row.data && (
                    <p className="text-text-secondary">
                      {t(row.data.found ? 'work.trials.inDesign' : 'work.trials.noDataInDesign', { detail: row.data.detail })}
                    </p>
                  )}
                  {errors[row.id] && <p role="alert" className="text-danger">{errors[row.id]}</p>}
                </div>
                {row.session && (
                  <button
                    type="button"
                    className={workButtonClass.secondary}
                    aria-label={t('work.trials.goTo', { environment: row.name })}
                    onClick={() => context.onOpenSession(row.session!.record.workspaceId, row.session!.record.tileId)}
                  >
                    {t('work.session.goTo')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {menu}
          <button
            type="button"
            className={workButtonClass.primary}
            disabled={opening || blocker !== null}
            aria-describedby={blocker ? blockerId : undefined}
            onClick={() => { void openMarked() }}
          >
            {t('work.trials.start', { count: chosen.length })}
          </button>
          {!hasPlainSession && (
            <button
              type="button"
              className={workButtonClass.secondary}
              disabled={opening || noProvider}
              onClick={() => { void openPlain() }}
            >
              {t('work.trials.plain')}
            </button>
          )}
          <p id={blockerId} className="min-w-0 flex-[1_1_220px] text-sm text-text-secondary">
            {t(blocker ?? 'work.trials.hint')}
          </p>
        </div>
      </div>
    </div>
  )
}
