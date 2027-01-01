import React, { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { BotDefinitionInput } from '@shared/bots'
import { BOT_TEMPLATES } from '@shared/botTemplates'
import type { BotTemplate } from '@shared/botTemplates'
import type { AgentProvider } from '@shared/types'
import { agentProviderDetails } from './AgentUsageIndicator'
import { BotAvatar } from './botVisuals'
import { settingsCardClass } from './settings/controls'

/** What a template fills in the bot form. */
export type BotTemplateFields = Pick<BotDefinitionInput, 'name' | 'icon' | 'color' | 'provider' | 'description' | 'role'>

const FOCUS_CLASS = 'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive)'

interface BotTemplatePickerProps {
  enabledProviders: AgentProvider[]
  onBlank: () => void
  onUse: (fields: BotTemplateFields) => void
}

export function BotTemplatePicker({ enabledProviders, onBlank, onUse }: BotTemplatePickerProps): React.ReactElement {
  const { t } = useTranslation()
  const ids = useId()
  const [picked, setPicked] = useState<BotTemplate>(BOT_TEMPLATES[0])

  const name = (template: BotTemplate): string => t(`bots.templates.items.${template.id}.name`)
  const description = (template: BotTemplate): string => t(`bots.templates.items.${template.id}.description`)
  const stage = (template: BotTemplate): string => t(`work.stages.${template.stage}`)
  const provider = enabledProviders.includes(picked.provider) ? picked.provider : enabledProviders[0] ?? 'claude'

  return (
    <div className="@container min-w-0">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @3xl:items-start">
        <section className="min-w-0 space-y-3" aria-labelledby={`${ids}-title`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h4 id={`${ids}-title`} className="text-sm text-text-display">{t('bots.templates.title')}</h4>
              <p className="mt-1 text-xs text-text-secondary">{t('bots.templates.help')}</p>
            </div>
            <button
              type="button"
              className={`shrink-0 rounded-full border border-border-visible px-4 py-2 text-sm text-text-primary transition-colors hover:bg-hover-bg ${FOCUS_CLASS}`}
              onClick={onBlank}
            >
              {t('bots.templates.blank')}
            </button>
          </div>
          <ul className="space-y-2">
            {BOT_TEMPLATES.map((template) => {
              const selected = template.id === picked.id
              return (
                <li key={template.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    className={`flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${FOCUS_CLASS} ${
                      selected ? 'border-accent bg-accent-subtle' : 'border-border-subtle bg-bg-secondary hover:bg-hover-bg'
                    }`}
                    onClick={() => setPicked(template)}
                  >
                    <BotAvatar icon={template.icon} color={template.color} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-text-display">{name(template)}</span>
                        <span className="shrink-0 rounded-full border border-border-visible px-2 text-xs text-text-secondary">{stage(template)}</span>
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-text-secondary">{description(template)}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section className={`${settingsCardClass} min-w-0`} aria-labelledby={`${ids}-picked`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-4">
            <BotAvatar icon={picked.icon} color={picked.color} size={34} />
            <div className="min-w-0 flex-1">
              <h4 id={`${ids}-picked`} className="text-sm text-text-display">{name(picked)}</h4>
              <p className="text-xs text-text-secondary">
                {t('bots.templates.meta', { stage: stage(picked), agent: agentProviderDetails[provider].label })}
              </p>
            </div>
            <button
              type="button"
              className={`shrink-0 rounded-full bg-accent px-4 py-2 text-sm text-(--accent-text) transition-colors hover:bg-(--accent-hover) ${FOCUS_CLASS}`}
              onClick={() => onUse({
                name: name(picked),
                icon: picked.icon,
                color: picked.color,
                provider,
                description: description(picked),
                role: picked.role,
              })}
            >
              {t('bots.templates.use')}
            </button>
          </div>
          <div className="px-4 py-4">
            <h5 className="text-xs text-text-secondary">{t('bots.templates.instructions')}</h5>
            <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-text-primary">{picked.role}</p>
          </div>
        </section>
      </div>
    </div>
  )
}
