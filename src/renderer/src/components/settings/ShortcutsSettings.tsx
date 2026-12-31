import React from 'react'
import { useTranslation } from 'react-i18next'
import { CONFIGURABLE_SHORTCUT_IDS, DEFAULT_SHORTCUTS } from '@shared/shortcuts'
import type { ShortcutId, ShortcutSettings } from '@shared/shortcuts'
import { getShortcutCatalog, SHORTCUT_LABEL_KEYS } from '@/utils/shortcutCatalog'
import { normalizeAccelerator } from '@/utils/shortcutResolver'
import { ShortcutInput } from '../ShortcutInput'
import { SettingsGroup, settingsButtonClass } from './controls'

interface ShortcutsSettingsProps {
  shortcuts: ShortcutSettings
  onShortcutChange: (id: ShortcutId, accelerator: string) => void
  onResetAll: () => void
}

export function ShortcutsSettings({ shortcuts, onShortcutChange, onResetAll }: ShortcutsSettingsProps): React.ReactElement {
  const { t } = useTranslation()
  const shortcutsAreDefault = CONFIGURABLE_SHORTCUT_IDS.every(
    (id) => normalizeAccelerator(shortcuts[id]) === normalizeAccelerator(DEFAULT_SHORTCUTS[id]),
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-xs leading-5 text-text-secondary">{t('settings.shortcutsHelp')}</p>
        <button
          type="button"
          className={settingsButtonClass}
          disabled={shortcutsAreDefault}
          onClick={onResetAll}
        >
          {t('settings.resetAllShortcuts')}
        </button>
      </div>

      {getShortcutCatalog(shortcuts).map((group) => (
        <SettingsGroup key={group.labelKey} title={t(group.labelKey)}>
          {group.items.map((item) => {
            const shortcutId = item.id
            if (shortcutId) {
              return (
                <ShortcutInput
                  key={`${group.labelKey}-${shortcutId}`}
                  shortcutId={shortcutId}
                  inputId={`shortcut-${shortcutId}`}
                  label={t(item.labelKey)}
                  shortcuts={shortcuts}
                  onChange={(accelerator) => onShortcutChange(shortcutId, accelerator)}
                  getShortcutName={(id) => t(SHORTCUT_LABEL_KEYS[id])}
                />
              )
            }
            return (
              <div key={`${group.labelKey}-${item.keys}`} className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="min-w-0 text-sm leading-6 text-text-display">{t(item.labelKey)}</span>
                <kbd className="shrink-0 py-1 font-mono text-xs text-text-secondary">
                  {item.keys}
                </kbd>
              </div>
            )
          })}
        </SettingsGroup>
      ))}
    </div>
  )
}
