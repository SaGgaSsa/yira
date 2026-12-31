import React, { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentProvider, WorkSettings as WorkSettingsValue } from '@shared/types'
import { agentProviderDetails } from '../AgentUsageIndicator'
import { SegmentedControl, SettingRow, SettingsGroup, SwitchRow, settingsFieldClass } from './controls'

interface WorkSettingsProps {
  value: WorkSettingsValue
  enabledProviders: readonly AgentProvider[]
  onChange: (patch: Partial<WorkSettingsValue>) => void
}

export function WorkSettings({ value, enabledProviders, onChange }: WorkSettingsProps): React.ReactElement {
  const { t } = useTranslation()
  const providerId = useId()
  const provider = value.defaultProvider && enabledProviders.includes(value.defaultProvider) ? value.defaultProvider : ''

  return (
    <div className="space-y-6">
      <SettingsGroup>
        <SwitchRow
          title={t('work.settings.enabled')}
          description={t('work.settings.enabledHint')}
          checked={value.enabled}
          onChange={(enabled) => onChange({ enabled })}
        />
      </SettingsGroup>

      {value.enabled && (
        <SettingsGroup title={t('work.settings.defaults')} description={t('work.settings.defaultsHint')}>
          <SettingRow
            title={t('work.create.flow')}
            description={t(value.defaultFlow === 'full' ? 'work.create.flowFullHint' : 'work.create.flowShortHint')}
            control={(
              <SegmentedControl
                ariaLabel={t('work.create.flow')}
                value={value.defaultFlow}
                options={[
                  { value: 'full', label: t('work.create.flowFull') },
                  { value: 'short', label: t('work.create.flowShort') },
                ]}
                onChange={(defaultFlow) => onChange({ defaultFlow })}
              />
            )}
          />
          <SettingRow
            title={t('work.session.provider')}
            description={t('work.settings.providerHint')}
            htmlFor={providerId}
            control={(
              <select
                id={providerId}
                className={settingsFieldClass}
                value={provider}
                onChange={(event) => onChange({ defaultProvider: (event.target.value || null) as AgentProvider | null })}
              >
                <option value="">{t('work.settings.providerFirst')}</option>
                {enabledProviders.map((item) => (
                  <option key={item} value={item}>{agentProviderDetails[item].label}</option>
                ))}
              </select>
            )}
          />
          <SwitchRow
            title={t('work.settings.worktree')}
            description={t('work.settings.worktreeHint')}
            checked={value.worktree}
            onChange={(worktree) => onChange({ worktree })}
          />
        </SettingsGroup>
      )}
    </div>
  )
}
