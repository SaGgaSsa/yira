import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentProvider, WorkSettings as WorkSettingsValue, WorkspaceMetadata } from '@shared/types'
import { WORK_BOT_STAGES } from '@shared/workBots'
import { useBots } from '@/hooks/useBots'
import { agentProviderDetails } from '../AgentUsageIndicator'
import { SelectMenu } from '../SelectMenu'
import { StageBotExceptions, StageBotSelect } from '../work/WorkStageBots'
import { SegmentedControl, SettingRow, SettingsGroup, SwitchRow } from './controls'

interface WorkSettingsProps {
  value: WorkSettingsValue
  enabledProviders: readonly AgentProvider[]
  onChange: (patch: Partial<WorkSettingsValue>) => void
}

function StageBotsGroup({ value, enabledProviders, onChange }: WorkSettingsProps): React.ReactElement | null {
  const { t } = useTranslation()
  const { bots, loaded } = useBots()
  const [workspaces, setWorkspaces] = useState<WorkspaceMetadata[]>([])

  useEffect(() => {
    let active = true
    window.electron.workspace.list()
      .then((list) => {
        if (active) setWorkspaces(list)
      })
      .catch(() => {
        if (active) setWorkspaces([])
      })
    return () => {
      active = false
    }
  }, [])

  if (!loaded) return null
  if (bots.length === 0) {
    return (
      <SettingsGroup title={t('work.create.actors')}>
        <p className="px-4 py-3 text-sm text-text-secondary">{t('work.bots.createInSettings')}</p>
      </SettingsGroup>
    )
  }
  return (
    <SettingsGroup title={t('work.create.actors')} description={t('work.bots.settingsHint')}>
      {WORK_BOT_STAGES.map((stage) => {
        const choice = {
          stage,
          value: value.bots,
          onChange: (next: WorkSettingsValue['bots']) => onChange({ bots: next }),
          bots,
          providers: enabledProviders,
        }
        return (
          <SettingRow
            key={stage}
            title={t(`work.stages.${stage}`)}
            description={t(`work.bots.stageHint.${stage}`)}
            control={<StageBotSelect {...choice} />}
          >
            {stage !== 'design' && workspaces.length > 0 && <StageBotExceptions {...choice} workspaces={workspaces} />}
          </SettingRow>
        )
      })}
    </SettingsGroup>
  )
}

export function WorkSettings({ value, enabledProviders, onChange }: WorkSettingsProps): React.ReactElement {
  const { t } = useTranslation()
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
            control={(
              <SelectMenu<AgentProvider | ''>
                ariaLabel={t('work.session.provider')}
                value={provider}
                options={[
                  { value: '', label: t('work.settings.providerFirst') },
                  ...enabledProviders.map((item) => ({ value: item, label: agentProviderDetails[item].label })),
                ]}
                onChange={(next) => onChange({ defaultProvider: next || null })}
              />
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

      {value.enabled && <StageBotsGroup value={value} enabledProviders={enabledProviders} onChange={onChange} />}
    </div>
  )
}
