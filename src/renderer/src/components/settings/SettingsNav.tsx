import React from 'react'
import { ArrowLeft, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Sidebar } from '../Sidebar'

interface SettingsNavProps<Id extends string> {
  sections: ReadonlyArray<{ id: Id; icon: LucideIcon; label: string }>
  active: Id
  onSelect: (id: Id) => void
  onBack: () => void
}

/** Settings sections, in the place and with the look of the workspace sidebar. */
export function SettingsNav<Id extends string>({ sections, active, onSelect, onBack }: SettingsNavProps<Id>): React.ReactElement {
  const { t } = useTranslation()
  return (
    <Sidebar collapsed={false}>
      <div className="flex min-h-full flex-col bg-bg-secondary py-4">
        <div className="mb-3 flex items-center gap-2 border-b border-border px-3 pb-3">
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-display"
            onClick={onBack}
            title={t('common.back')}
            aria-label={t('common.back')}
          >
            <ArrowLeft size={14} aria-hidden="true" />
          </button>
          <span className="nd-label text-text-secondary">{t('settings.pageTitle')}</span>
        </div>
        <nav aria-label={t('settings.pageTitle')} className="flex flex-col gap-0.5 px-3">
          {sections.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? 'page' : undefined}
              className={`flex h-9 w-full items-center gap-3 rounded-md px-2 text-left text-sm transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-text-display ${
                active === id
                  ? 'bg-hover-bg text-text-display'
                  : 'text-text-secondary hover:bg-hover-bg hover:text-text-display'
              }`}
              onClick={() => onSelect(id)}
            >
              <Icon size={14} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>
      </div>
    </Sidebar>
  )
}
