import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DbxConnectionsResult } from '@shared/environments'
import { SettingsGroup, settingsButtonClass, SwitchRow } from './controls'

const DBX_REPOSITORY_URL = 'https://github.com/t8y2/dbx'
const DBX_MCP_DOCS_URL = 'https://dbxio.com/en/docs/mcp'
const INSTALL_COMMAND = 'npm install -g @dbx-app/mcp-server'
const AGENT_COMMANDS = [
  { agent: 'Claude Code', command: 'claude mcp add --scope user dbx -- dbx-mcp-server' },
  { agent: 'Codex', command: 'codex mcp add dbx -- dbx-mcp-server' },
]

const linkClass = 'text-text-primary underline decoration-border-visible underline-offset-4 hover:decoration-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-accent'

export interface DbxConnectionsState {
  /** Null while DBX is off or before the first answer. */
  result: DbxConnectionsResult | null
  loading: boolean
  load: () => void
}

export function useDbxConnections(enabled: boolean): DbxConnectionsState {
  const [state, setState] = useState<{ result: DbxConnectionsResult | null; loading: boolean }>({
    result: null,
    loading: false,
  })
  const requestRef = useRef(0)

  // The previous result stays while loading, so the warnings of the list do not blink.
  const load = useCallback((): void => {
    if (!enabled) return
    const request = ++requestRef.current
    setState((current) => ({ ...current, loading: true }))
    void window.electron.environments.listConnections()
      .catch((error: unknown): DbxConnectionsResult => ({
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      }))
      .then((result) => {
        if (request === requestRef.current) setState({ result, loading: false })
      })
  }, [enabled])

  useEffect(() => {
    load()
    return () => {
      requestRef.current += 1
    }
  }, [load])

  return {
    result: enabled ? state.result : null,
    loading: enabled && (state.loading || state.result === null),
    load,
  }
}

function ExternalLink({ url, children }: { url: string; children: React.ReactNode }): React.ReactElement {
  return (
    <a
      href={url}
      className={linkClass}
      onClick={(event) => {
        event.preventDefault()
        // The address stays written to copy it.
        void window.electron.shell.openExternal(url).catch(() => undefined)
      }}
    >
      {children}
    </a>
  )
}

function Command({ command }: { command: string }): React.ReactElement {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <code className="min-w-0 break-all rounded-lg bg-bg-tertiary px-2 py-1 font-mono text-xs text-text-primary">{command}</code>
      <button
        type="button"
        className={settingsButtonClass}
        aria-label={t(copied ? 'environments.copiedAria' : 'environments.copyAria', { command })}
        onClick={() => {
          void window.electron.clipboard.writeText(command).then(() => setCopied(true)).catch(() => undefined)
        }}
      >
        {t(copied ? 'environments.copied' : 'environments.copy')}
      </button>
    </div>
  )
}

function McpGuide(): React.ReactElement {
  const { t } = useTranslation()

  return (
    <div className="mt-2 text-xs leading-5 text-text-secondary">
      <ol className="list-decimal space-y-2 pl-4">
        <li>{t('environments.guideInstall')}</li>
        <li>
          {t('environments.guideServer')}
          <Command command={INSTALL_COMMAND} />
        </li>
        <li>
          {t('environments.guideAgent')}
          {AGENT_COMMANDS.map(({ agent, command }) => (
            <div key={agent} className="mt-1">
              <div className="text-text-primary">{agent}</div>
              <Command command={command} />
            </div>
          ))}
        </li>
        <li>{t('environments.guideCheck')}</li>
      </ol>
      <p className="mt-2">{t('environments.guidePermissions')}</p>
      <p className="mt-2">
        <ExternalLink url={DBX_MCP_DOCS_URL}>{t('environments.guideDocs')}</ExternalLink>
        {' '}
        <span className="break-all font-mono">{DBX_MCP_DOCS_URL}</span>
      </p>
    </div>
  )
}

function ConnectionsStatus({ connections }: { connections: DbxConnectionsState }): React.ReactElement {
  const { t } = useTranslation()
  const { result, loading, load } = connections

  return (
    <div className="flex flex-col items-start gap-2 px-4 py-3">
      {loading || !result ? (
        <p role="status" className="text-xs leading-5 text-text-secondary">{t('environments.connectionsLoading')}</p>
      ) : result.status === 'not-found' ? (
        <p role="status" className="text-xs leading-5 text-warning">{t('environments.connectionsNotFound')}</p>
      ) : result.status === 'error' ? (
        <p role="alert" className="break-words text-xs leading-5 text-danger">
          {t('environments.connectionsError', { message: result.message })}
        </p>
      ) : (
        <div role="status" className="min-w-0">
          <p className="text-xs leading-5 text-text-primary">
            {t('environments.dbxFound', { count: result.connections.length })}
          </p>
          {result.connections.length > 0 && (
            <ul className="flex flex-wrap gap-x-3 font-mono text-xs leading-5 text-text-secondary">
              {result.connections.map(({ id, name }) => <li key={id} className="break-all">{name}</li>)}
            </ul>
          )}
        </div>
      )}
      {!loading && (
        <button type="button" className={settingsButtonClass} onClick={load}>{t('environments.checkAgain')}</button>
      )}
    </div>
  )
}

export function DbxSettings({ enabled, connections, onEnabledChange }: {
  enabled: boolean
  connections: DbxConnectionsState
  onEnabledChange: (enabled: boolean) => void
}): React.ReactElement {
  const { t } = useTranslation()
  const notFound = connections.result?.status === 'not-found'

  return (
    <SettingsGroup title="DBX">
      <SwitchRow
        title={t('environments.dbxEnabled')}
        description={t('environments.dbxEnabledHint')}
        checked={enabled}
        onChange={onEnabledChange}
      >
        <p className="text-xs leading-5 text-text-secondary">
          <ExternalLink url={DBX_REPOSITORY_URL}>{t('environments.dbxRepository')}</ExternalLink>
          {' '}
          <span className="break-all font-mono">{DBX_REPOSITORY_URL}</span>
        </p>
      </SwitchRow>
      {enabled && <ConnectionsStatus connections={connections} />}
      {enabled && (
        <div className="px-4 py-3">
          {notFound ? (
            <>
              <h3 className="text-sm text-text-display">{t('environments.guideTitle')}</h3>
              <McpGuide />
            </>
          ) : (
            <details>
              <summary className="cursor-pointer text-sm text-text-secondary hover:text-text-display">
                {t('environments.guideTitle')}
              </summary>
              <McpGuide />
            </details>
          )}
        </div>
      )}
    </SettingsGroup>
  )
}
