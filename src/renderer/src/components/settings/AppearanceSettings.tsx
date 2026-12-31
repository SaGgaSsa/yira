import React from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { APP_THEMES, isLightColorPreset } from '@shared/appThemes'
import type { UserSettings, WindowBackgroundMaterial } from '@shared/types'
import { useSettingsStore } from '@/store/settingsStore'
import { SegmentedControl, SettingRow, SettingsGroup } from './controls'

interface AppearanceSettingsProps {
  draft: UserSettings
  backgroundMaterialSupported: WindowBackgroundMaterial[]
  onAppearanceChange: (appearance: UserSettings['appearance']) => void
  onThemeChange: (themeId: UserSettings['themeId']) => void
  onChange: (patch: Partial<UserSettings>) => void
}

export function AppearanceSettings({
  draft,
  backgroundMaterialSupported,
  onAppearanceChange,
  onThemeChange,
  onChange,
}: AppearanceSettingsProps): React.ReactElement {
  const { t } = useTranslation()
  const requiresRestart = useSettingsStore((s) => s.windowBackgroundMaterialRequiresRestart)

  const themeGroups = [
    { label: t('settings.dark'), themes: APP_THEMES.filter((theme) => !isLightColorPreset(theme.id)) },
    { label: t('settings.light'), themes: APP_THEMES.filter((theme) => isLightColorPreset(theme.id)) },
  ]
  const windowBackgroundMaterial = backgroundMaterialSupported.includes(draft.windowBackgroundMaterial)
    ? draft.windowBackgroundMaterial
    : 'none'
  const windowBackgroundOptions = ([
    { value: 'none' as const, label: t('settings.windowBackgroundNone') },
    { value: 'mica' as const, label: t('settings.windowBackgroundMica') },
    { value: 'acrylic' as const, label: t('settings.windowBackgroundAcrylic') },
    { value: 'translucent' as const, label: t('settings.windowBackgroundTranslucent') },
  ]).filter(({ value }) => backgroundMaterialSupported.includes(value))

  return (
    <div className="space-y-6">
      <SettingsGroup
        title={t('settings.theme')}
        description={(
          <>
            <span className="block">{t('settings.appThemeDescription')}</span>
            <span className="block">{t('settings.themePreviewHint')}</span>
          </>
        )}
      >
        <div className="space-y-4 p-4">
          {themeGroups.map((group) => (
            <div key={group.label}>
              <div className="mb-2 text-xs text-text-secondary">{group.label}</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {group.themes.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={draft.themeId === theme.id}
                    onClick={() => onThemeChange(theme.id)}
                    className={`min-w-0 rounded-lg border p-2 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      draft.themeId === theme.id
                        ? 'border-accent ring-1 ring-accent'
                        : 'border-border-visible hover:border-text-secondary'
                    }`}
                    style={{ background: theme.tokens['--surface'], color: theme.tokens['--text-primary'] }}
                  >
                    <span className="flex h-5 overflow-hidden rounded-md" aria-hidden="true">
                      {(['--black', '--surface-raised', '--accent', '--success', '--interactive'] as const).map((token) => (
                        <span key={token} className="flex-1" style={{ background: theme.tokens[token] }} />
                      ))}
                    </span>
                    <span className="mt-2 flex items-center justify-between gap-1">
                      <span className="truncate text-xs">{theme.label}</span>
                      {draft.themeId === theme.id && <Check size={12} className="shrink-0" aria-hidden="true" />}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SettingsGroup>

      <SettingsGroup>
        <SettingRow
          title={t('settings.mode')}
          description={t('settings.defaultAppearanceDescription')}
          control={(
            <SegmentedControl
              ariaLabel={t('settings.mode')}
              value={draft.appearance}
              disabled={draft.themeId !== 'default'}
              onChange={onAppearanceChange}
              options={[
                { value: 'dark', icon: Moon, label: t('settings.dark') },
                { value: 'light', icon: Sun, label: t('settings.light') },
                { value: 'system', icon: Monitor, label: t('settings.system') },
              ]}
            />
          )}
        />
        <SettingRow
          title={t('settings.windowBackgroundEffect')}
          description={backgroundMaterialSupported.length === 1 ? t('settings.requiresWindows11') : undefined}
          control={(
            <SegmentedControl
              ariaLabel={t('settings.windowBackgroundEffect')}
              value={windowBackgroundMaterial}
              disabled={backgroundMaterialSupported.length === 1}
              onChange={(value) => onChange({ windowBackgroundMaterial: value })}
              options={windowBackgroundOptions}
            />
          )}
        >
          {backgroundMaterialSupported.includes('translucent') && (
            <div className="space-y-1 text-xs leading-5 text-text-secondary">
              <p>{t('settings.windowBackgroundRequiresRestart')}</p>
              {requiresRestart && <p>{t('settings.windowBackgroundAppliedAfterRestart')}</p>}
              <p>{t('settings.windowBackgroundBlurHelp')}</p>
            </div>
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.language')}
          description={t('settings.languageDescription')}
          control={(
            <SegmentedControl
              ariaLabel={t('settings.language')}
              value={draft.language}
              onChange={(language) => onChange({ language })}
              options={[
                { value: 'en', label: t('settings.english') },
                { value: 'es', label: t('settings.spanish') },
              ]}
            />
          )}
        />
      </SettingsGroup>
    </div>
  )
}
