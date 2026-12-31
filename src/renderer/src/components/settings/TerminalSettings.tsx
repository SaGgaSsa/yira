import React from 'react'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react'
import type { TerminalThemeId } from '@shared/terminalThemes'
import { TERMINAL_THEMES } from '@shared/terminalThemes'
import type { UserSettings } from '@shared/types'
import { getXtermTheme, resolveTerminalThemeId } from '@/utils/terminalTheme'
import { SettingsGroup, SwitchRow } from './controls'

interface TerminalSettingsProps {
  draft: UserSettings
  onThemeChange: (themeId: TerminalThemeId) => void
  onAttentionChange: (enabled: boolean) => void
}

export function TerminalSettings({ draft, onThemeChange, onAttentionChange }: TerminalSettingsProps): React.ReactElement {
  const { t } = useTranslation()
  const followLight = draft.themeId === 'default'
    && (draft.appearance === 'light' || (draft.appearance === 'system' && !window.matchMedia('(prefers-color-scheme: dark)').matches))

  return (
    <div className="space-y-6">
      <SettingsGroup title={t('settings.theme')} description={t('settings.themePreviewHint')}>
        <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3 xl:grid-cols-4">
          {TERMINAL_THEMES.map((theme) => {
            const colors = getXtermTheme(resolveTerminalThemeId(theme.id, draft.themeId, followLight))
            const isActive = draft.terminal.themeId === theme.id

            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={isActive}
                className={`min-w-0 rounded-lg border bg-bg-primary p-1.5 text-left transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  isActive ? 'border-accent ring-1 ring-accent' : 'border-border-visible hover:border-text-secondary'
                }`}
                onClick={() => onThemeChange(theme.id)}
              >
                <span
                  className="flex h-9 items-center gap-1.5 rounded-md px-2 font-mono text-xs"
                  style={{
                    background: colors.background,
                    color: colors.foreground,
                  }}
                >
                  <span style={{ color: colors.green }}>$</span>
                  <span>ls</span>
                  <span className="h-2 w-2 rounded-full" style={{ background: colors.blue }} />
                  <span className="h-2 w-2 rounded-full" style={{ background: colors.magenta }} />
                  <span className="ml-auto h-3 w-1.5" style={{ background: colors.cursor }} />
                </span>
                <span className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                  <span className="truncate text-xs text-text-display">
                    {theme.id === 'yira-default' ? t('settings.followAppTheme') : theme.label}
                  </span>
                  {isActive && <Check size={12} className="shrink-0 text-text-display" aria-hidden="true" />}
                </span>
              </button>
            )
          })}
        </div>
      </SettingsGroup>

      <SettingsGroup>
        <SwitchRow
          title={t('settings.terminalActivity')}
          description={t('settings.terminalActivityDescription')}
          checked={draft.terminal.attentionEnabled}
          onChange={onAttentionChange}
        />
      </SettingsGroup>
    </div>
  )
}
