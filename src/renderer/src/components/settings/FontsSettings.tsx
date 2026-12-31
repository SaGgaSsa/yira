import React, { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { UserSettings } from '@shared/types'
import {
  DEFAULT_INTERFACE_FONT_STACK,
  DEFAULT_MONO_FONT_STACK,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
} from '@shared/userSettings'
import { FontFamilyPicker } from '../FontFamilyPicker'
import { SettingRow, SettingsGroup } from './controls'

interface FontsSettingsProps {
  draft: UserSettings
  onChange: (patch: Partial<UserSettings>) => void
}

function FontSizeRow({ title, value, onChange }: {
  title: string
  value: number
  onChange: (size: number) => void
}): React.ReactElement {
  const id = useId()
  return (
    <SettingRow
      title={title}
      htmlFor={id}
      control={(
        <div className="flex max-w-full items-center gap-3">
          <input
            id={id}
            className="w-56 min-w-0 accent-(--accent)"
            type="range"
            min={MIN_FONT_SIZE_PX}
            max={MAX_FONT_SIZE_PX}
            step={1}
            value={value}
            onChange={(event) => onChange(Number(event.target.value))}
          />
          <span className="w-12 shrink-0 text-right text-sm tabular-nums text-text-secondary">{value}px</span>
        </div>
      )}
    />
  )
}

export function FontsSettings({ draft, onChange }: FontsSettingsProps): React.ReactElement {
  const { t } = useTranslation()

  return (
    <div className="space-y-6">
      <SettingsGroup>
        <FontSizeRow
          title={t('settings.interfaceFontSize')}
          value={draft.interfaceFontSizePx}
          onChange={(interfaceFontSizePx) => onChange({ interfaceFontSizePx })}
        />
        <FontSizeRow
          title={t('settings.tileContentFontSize')}
          value={draft.tileFontSizePx}
          onChange={(tileFontSizePx) => onChange({ tileFontSizePx })}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.fontFamily')} description={t('settings.fontFamilyDescription')}>
        <SettingRow
          title={t('settings.interfaceFontFamily')}
          control={(
            <FontFamilyPicker
              value={draft.interfaceFontFamily}
              bundledName="Saira"
              fallbackStack={DEFAULT_INTERFACE_FONT_STACK}
              ariaLabel={t('settings.interfaceFontFamily')}
              onChange={(interfaceFontFamily) => onChange({ interfaceFontFamily })}
            />
          )}
        />
        <SettingRow
          title={t('settings.monoFontFamily')}
          control={(
            <FontFamilyPicker
              value={draft.monoFontFamily}
              bundledName="IBM Plex Mono"
              fallbackStack={DEFAULT_MONO_FONT_STACK}
              monospaceOnly
              ariaLabel={t('settings.monoFontFamily')}
              onChange={(monoFontFamily) => onChange({ monoFontFamily })}
            />
          )}
        />
      </SettingsGroup>
    </div>
  )
}
