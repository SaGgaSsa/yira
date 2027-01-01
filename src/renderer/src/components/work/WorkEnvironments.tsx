import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ENVIRONMENT_LIMITS, environmentsForWorkspaces } from '@shared/environments'
import type { Work } from '@shared/work'
import { SelectMenu } from '../SelectMenu'
import { RemovableChip, workButtonClass, type WorkViewContext } from './shared'

/** Name in Settings; `fallback` for one that was removed from there. */
export function environmentName(context: WorkViewContext, id: string, fallback: string): string {
  return context.environments.find((candidate) => candidate.id === id)?.name ?? fallback
}

/** Environments the sessions of a work can query; they can be changed while it is in progress. */
export function WorkEnvironments({ context, work }: {
  context: WorkViewContext
  work: Work
}): React.ReactElement | null {
  const { t } = useTranslation()
  const [extra, setExtra] = useState('')
  const ids = work.environmentIds ?? []
  const offered = environmentsForWorkspaces(context.environments, work.workspaceIds)
  if (!context.dbxEnabled || (offered.length === 0 && ids.length === 0)) return null

  const editable = work.phase === 'tasks' || work.phase === 'design'
  const others = offered.filter((environment) => !ids.includes(environment.id))
  const full = ids.length >= ENVIRONMENT_LIMITS.perSession
  const save = (environmentIds: string[]) => context.run(() => context.api.updateWork(work.id, { environmentIds }))
  const add = async () => {
    const existing = ids.filter((id) => context.environments.some((environment) => environment.id === id))
    if (await save([...existing, extra])) setExtra('')
  }

  return (
    <section className="flex flex-col items-start gap-3">
      <h2 className="text-base font-semibold text-text-display">{t('work.environments.title')}</h2>
      {ids.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('work.environments.none')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {ids.map((id) => {
            const name = environmentName(context, id, t('work.environments.removed'))
            return (
              <li key={id} className="flex min-w-0">
                {editable ? (
                  <RemovableChip
                    name={name}
                    removeLabel={t('work.environments.remove', { environment: name })}
                    onRemove={() => { void save(ids.filter((candidate) => candidate !== id)) }}
                  />
                ) : (
                  <span className="break-words text-base text-text-primary">{name}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editable && others.length > 0 && !full && (
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu
            ariaLabel={t('work.environments.add')}
            placeholder={t('work.environments.chooseOne')}
            value={extra}
            options={others.map(({ id, name }) => ({ value: id, label: name }))}
            onChange={setExtra}
          />
          <button type="button" className={workButtonClass.secondary} disabled={!extra} onClick={() => { void add() }}>
            {t('work.environments.add')}
          </button>
        </div>
      )}
      {editable && full && (
        <p className="text-sm text-text-secondary">{t('work.environments.limit', { max: ENVIRONMENT_LIMITS.perSession })}</p>
      )}
      {editable && <p className="text-sm text-text-secondary">{t('work.environments.openKeep')}</p>}
    </section>
  )
}
