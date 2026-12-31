import React from 'react'
import { ClipboardList } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { pendingForUser } from '@shared/work'
import type { AgentActiveSession } from '@shared/types'
import type { WorkApi } from '@shared/workApi'
import { useWork } from '@/hooks/useWork'
import { undeliveredMessages } from '@/utils/workView'

interface WorkButtonProps {
  api: WorkApi
  sessions: readonly AgentActiveSession[]
  active: boolean
  onClick: () => void
}

/** Title bar button of the Work view, with how many things wait for the user. */
export function WorkButton({ api, sessions, active, onClick }: WorkButtonProps): React.ReactElement {
  const { t } = useTranslation()
  const { snapshot, now } = useWork(api)
  const pending = pendingForUser(snapshot).length + undeliveredMessages(snapshot, sessions, now).length
  const label = pending > 0 ? `${t('work.title')}: ${t('work.pending.title', { count: pending })}` : t('work.title')

  return (
    <button
      type="button"
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors ${
        active
          ? 'bg-text-primary text-text-inverse'
          : 'text-text-secondary hover:bg-hover-bg hover:text-text-primary'
      }`}
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
    >
      <ClipboardList size={14} />
      <span>{t('work.title')}</span>
      {pending > 0 && (
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 font-mono text-[10px] leading-none text-black">
          {pending > 99 ? '99+' : pending}
        </span>
      )}
    </button>
  )
}
