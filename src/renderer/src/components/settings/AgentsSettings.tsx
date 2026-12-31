import React from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentDetectionSnapshot, AgentProvider, AgentUsageSource, UserSettings } from '@shared/types'
import { MOD_PANEL_PROMPT } from '@/utils/modPanelPrompt'
import { agentProviderDetails } from '../AgentUsageIndicator'
import { SettingRow, SettingsGroup, Switch, SwitchRow, settingsButtonClass } from './controls'

const AGENT_STATUS_MIN_VERSION = { claude: '2.1.295', codex: '0.163' } as const

interface AgentsSettingsProps {
  draft: UserSettings
  detection: AgentDetectionSnapshot | null
  hookMessages: Partial<Record<AgentProvider, string>>
  modPanelPromptCopied: boolean
  onAgentEnabledChange: (provider: AgentUsageSource, enabled: boolean) => void
  onAgentAlertsChange: (enabled: boolean) => void
  onDesktopAlertsChange: (enabled: boolean) => void
  onWorktreesDirectoryChange: (directory: string) => void
  onRemoveHooks: (provider: AgentProvider) => void
  onCopyModPanelPrompt: () => void
}

function AgentLogo({ provider }: { provider: AgentUsageSource }): React.ReactElement {
  return (
    <img
      className="size-7 shrink-0 object-contain"
      src={agentProviderDetails[provider].logoPath}
      alt=""
      aria-hidden="true"
    />
  )
}

export function AgentsSettings({
  draft,
  detection: agentDetection,
  hookMessages,
  modPanelPromptCopied,
  onAgentEnabledChange,
  onAgentAlertsChange,
  onDesktopAlertsChange,
  onWorktreesDirectoryChange,
  onRemoveHooks,
  onCopyModPanelPrompt,
}: AgentsSettingsProps): React.ReactElement {
  const { t } = useTranslation()

  return (
    <div className="space-y-6">
      <SettingsGroup>
        <SwitchRow
          title={t('settings.agentAlerts')}
          description={t('settings.agentAlertsDescription')}
          checked={draft.terminal.agentAlertsEnabled}
          onChange={onAgentAlertsChange}
        />
        <SwitchRow
          title={t('settings.desktopAlerts')}
          description={t('settings.desktopAlertsDescription')}
          checked={draft.notifications.desktopAlertsEnabled}
          onChange={onDesktopAlertsChange}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.agentIntegrations')}>
        {(['claude', 'codex'] as const).map((provider) => {
          const detection = agentDetection?.[provider]
          const enabled = draft.agents[provider].enabled
          const busy = !detection?.installed && !enabled
          return (
            <SettingRow
              key={provider}
              title={agentProviderDetails[provider].label}
              leading={<AgentLogo provider={provider} />}
              description={(
                <>
                  <p>
                    {detection
                      ? detection.installed
                        ? t('settings.agentInstalled', { path: provider === 'claude' ? '~/.claude' : '~/.codex' })
                        : t('settings.agentNotInstalled')
                      : t('settings.agentDetecting')}
                  </p>
                  <p>
                    {enabled
                      ? t('settings.agentStatusRequirement', { version: AGENT_STATUS_MIN_VERSION[provider] })
                      : t('settings.agentDisabled')}
                  </p>
                </>
              )}
              control={(
                <Switch
                  ariaLabel={`${agentProviderDetails[provider].label} ${t('settings.enableAgent')}`}
                  checked={enabled}
                  disabled={busy}
                  onChange={(checked) => onAgentEnabledChange(provider, checked)}
                />
              )}
            >
              {enabled && (detection?.hooksInstalled || hookMessages[provider]) && (
                <div className="space-y-2 pl-10 text-xs leading-5 text-text-secondary">
                  {detection?.hooksInstalled && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-auto">{t('settings.legacyHooksFound')}</span>
                      <button type="button" className={settingsButtonClass} onClick={() => onRemoveHooks(provider)}>
                        {t('settings.legacyHooksRemove')}
                      </button>
                    </div>
                  )}
                  {hookMessages[provider] && (
                    <p className="break-words" role="status">{hookMessages[provider]}</p>
                  )}
                </div>
              )}
            </SettingRow>
          )
        })}
        <SettingRow
          title={agentProviderDetails.opencode.label}
          leading={<AgentLogo provider="opencode" />}
          description={(
            <>
              <p>
                {agentDetection
                  ? agentDetection.opencode.installed
                    ? t('settings.agentInstalled', { path: '~/.local/share/opencode' })
                    : t('settings.agentNotInstalled')
                  : t('settings.agentDetecting')}
              </p>
              <p>{draft.agents.opencode?.enabled === true ? t('settings.agentUsageOnly') : t('settings.agentDisabled')}</p>
            </>
          )}
          control={(
            <Switch
              ariaLabel={`${agentProviderDetails.opencode.label} ${t('settings.enableAgent')}`}
              checked={draft.agents.opencode?.enabled === true}
              disabled={!agentDetection?.opencode.installed && draft.agents.opencode?.enabled !== true}
              onChange={(checked) => onAgentEnabledChange('opencode', checked)}
            />
          )}
        />
      </SettingsGroup>

      <SettingsGroup>
        <SettingRow
          title={t('settings.worktreesDirectory')}
          description={(
            <>
              <p>{t('settings.worktreesDirectoryDescription')}</p>
              <p className="mt-1 break-all font-mono text-text-primary">
                {draft.worktreesDirectory || t('settings.worktreesDirectoryDefault')}
              </p>
            </>
          )}
          control={(
            <div className="flex flex-wrap gap-2">
              {draft.worktreesDirectory && (
                <button type="button" className={settingsButtonClass} onClick={() => onWorktreesDirectoryChange('')}>
                  {t('settings.worktreesDirectoryReset')}
                </button>
              )}
              <button
                type="button"
                className={settingsButtonClass}
                onClick={() => {
                  void window.electron.files.selectFolder(draft.worktreesDirectory || undefined).then((folder) => {
                    if (!folder) return
                    onWorktreesDirectoryChange(folder.path)
                  })
                }}
              >
                {t('settings.worktreesDirectoryChoose')}
              </button>
            </div>
          )}
        />
        <SettingRow
          title={t('settings.modPanels')}
          description={(
            <>
              <p>{t('settings.modPanelsDescription')}</p>
              <p className="mt-1">{t('settings.modPanelsSteps')}</p>
            </>
          )}
          control={(
            <button type="button" className={settingsButtonClass} onClick={onCopyModPanelPrompt}>
              {modPanelPromptCopied ? t('settings.modPanelPromptCopied') : t('settings.copyModPanelPrompt')}
            </button>
          )}
        >
          <details>
            <summary className="cursor-pointer text-xs text-text-secondary hover:text-text-display">
              {t('settings.showModPanelPrompt')}
            </summary>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg-tertiary p-3 font-mono text-xs text-text-secondary">
              {MOD_PANEL_PROMPT}
            </pre>
          </details>
        </SettingRow>
      </SettingsGroup>
    </div>
  )
}
