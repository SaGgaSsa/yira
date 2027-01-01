import React, { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { COMPOSE_VARIABLES, composeProjectName, DBX_SCOPE_VARIABLE } from '@shared/environments'
import type { EnvironmentVariablesMode, EnvironmentVariablesResult } from '@shared/environments'
import { settingsButtonClass } from './controls'

const READ_DELAY_MS = 250
const HIDDEN_VALUE = '•••'

const hintClass = 'text-xs leading-5 text-text-secondary'
const nameClass = 'break-all font-mono text-xs leading-5 text-text-display'
const valueClass = 'break-all font-mono text-xs leading-5 text-text-primary'

function Variable({ name, value, explanation }: {
  name: string
  value: string
  explanation?: string
}): React.ReactElement {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 border-t border-border-subtle py-1.5">
      <dt className={`min-w-0 flex-[1_1_180px] ${nameClass}`}>{name}</dt>
      <dd className="min-w-0 flex-[2_1_240px]">
        <div className={valueClass}>{value}</div>
        {explanation && <div className={hintClass}>{explanation}</div>}
      </dd>
    </div>
  )
}

/** Variables written in a file. The values can be passwords, so they are shown only on request. */
function FileVariables({ path, mode }: { path: string; mode: EnvironmentVariablesMode }): React.ReactElement {
  const { t } = useTranslation()
  const titleId = useId()
  const [result, setResult] = useState<EnvironmentVariablesResult | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      void window.electron.environments.readVariables(path)
        .catch((): EnvironmentVariablesResult => ({ status: 'error' }))
        .then((next) => {
          if (active) setResult(next)
        })
    }, READ_DELAY_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [attempt, path])

  const variables = result?.status === 'ok' ? result.variables : []

  return (
    <div role="group" aria-labelledby={titleId} className="flex flex-col items-start gap-2">
      <div id={titleId} className="text-xs leading-5 text-text-primary">
        {t(mode === 'compose' ? 'environments.fileVariablesCompose' : 'environments.fileVariablesSession')}
      </div>
      {!result ? (
        <p role="status" className={hintClass}>{t('environments.readingFile')}</p>
      ) : result.status === 'missing' ? (
        <p role="status" className="text-xs leading-5 text-warning">{t('environments.readMissing')}</p>
      ) : result.status === 'error' ? (
        <p role="alert" className="text-xs leading-5 text-danger">{t('environments.readError')}</p>
      ) : variables.length === 0 ? (
        <p role="status" className={hintClass}>{t('environments.noVariables')}</p>
      ) : (
        <dl className="w-full">
          {variables.map(({ name, value }) => (
            <Variable key={name} name={name} value={shown ? value : HIDDEN_VALUE} />
          ))}
        </dl>
      )}
      <div className="flex flex-wrap gap-2">
        {variables.length > 0 && (
          <button type="button" className={settingsButtonClass} onClick={() => setShown((current) => !current)}>
            {t(shown ? 'environments.hideValues' : 'environments.showValues')}
          </button>
        )}
        {result && (
          <button
            type="button"
            className={settingsButtonClass}
            onClick={() => {
              setResult(null)
              setAttempt((current) => current + 1)
            }}
          >
            {t('environments.readAgain')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Every value a session of this environment starts with. */
export function EnvironmentVariables({ name, path, mode, dbxEnabled, connectionId }: {
  name: string
  /** Full path of the variables file; empty without one. */
  path: string
  mode: EnvironmentVariablesMode
  dbxEnabled: boolean
  /** The DBX connection with the name of the environment, when there is exactly one. */
  connectionId: string | null
}): React.ReactElement | null {
  const { t } = useTranslation()
  const titleId = useId()
  const composeFile = mode === 'compose' && path !== ''
  if (!path && !connectionId) return null

  return (
    <div role="group" aria-labelledby={titleId} className="flex flex-col gap-2">
      <div id={titleId} className="text-sm text-text-display">{t('environments.receives')}</div>
      {(connectionId || composeFile) && (
        <dl>
          {connectionId && (
            <Variable name={DBX_SCOPE_VARIABLE} value={connectionId} explanation={t('environments.scopeExplain')} />
          )}
          {composeFile && (
            <>
              <Variable name={COMPOSE_VARIABLES.file} value={path} explanation={t('environments.composeFileExplain')} />
              <Variable
                name={COMPOSE_VARIABLES.project}
                value={composeProjectName(name)}
                explanation={t('environments.composeProjectExplain')}
              />
            </>
          )}
        </dl>
      )}
      {path && <FileVariables key={path} path={path} mode={mode} />}
      {path && dbxEnabled && <p className={hintClass}>{t('environments.oneEnvironment')}</p>}
    </div>
  )
}
