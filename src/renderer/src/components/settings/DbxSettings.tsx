import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DBX_SCOPE_VARIABLE } from '@shared/environments'
import { SettingsGroup, settingsButtonClass, SwitchRow } from './controls'

const DBX_REPOSITORY_URL = 'https://github.com/t8y2/dbx'
const DBX_MCP_DOCS_URL = 'https://dbxio.com/en/docs/mcp'
const INSTALL_COMMAND = 'npm install -g @dbx-app/mcp-server'
const CLAUDE_COMMAND = 'claude mcp add --scope user dbx -- dbx-mcp-server'
// Codex only hands its MCP servers the variables listed in `env_vars`.
const CODEX_CONFIG = `[mcp_servers.dbx]
command = "dbx-mcp-server"
env_vars = ["${DBX_SCOPE_VARIABLE}"]`

const linkClass = 'text-text-primary underline decoration-border-visible underline-offset-4 hover:decoration-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-accent'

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
      <code className="min-w-0 whitespace-pre-wrap break-all rounded-lg bg-bg-tertiary px-2 py-1 font-mono text-xs text-text-primary">{command}</code>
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
          <div className="mt-1 text-text-primary">Claude Code</div>
          <Command command={CLAUDE_COMMAND} />
          <div className="mt-1 text-text-primary">{t('environments.guideCodex')}</div>
          <Command command={CODEX_CONFIG} />
        </li>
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

export function DbxSettings({ enabled, onEnabledChange }: {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
}): React.ReactElement {
  const { t } = useTranslation()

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
      {enabled && (
        <details className="px-4 py-3">
          <summary className="cursor-pointer text-sm text-text-secondary hover:text-text-display">
            {t('environments.guideTitle')}
          </summary>
          <McpGuide />
        </details>
      )}
    </SettingsGroup>
  )
}
