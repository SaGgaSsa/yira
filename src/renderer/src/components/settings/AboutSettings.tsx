import React from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Download, ExternalLink, FileText, RefreshCw } from 'lucide-react'
import type { UpdateState } from '@shared/types'
import { useUpdateStore } from '@/store/updateStore'
import type { LegalDocumentId } from '../LegalDocuments'
import { SettingRow, SettingsGroup, settingsButtonClass } from './controls'

const SUPPORT_REPOSITORY_URL = 'https://github.com/SaGgaSsa/yira'

const primaryButtonClass = 'inline-flex shrink-0 items-center gap-2 rounded-full bg-accent px-3.5 py-1.5 text-sm text-(--accent-text) transition-colors hover:bg-(--accent-hover) focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

interface AboutSettingsProps {
  privacyButtonRef: React.Ref<HTMLButtonElement>
  termsButtonRef: React.Ref<HTMLButtonElement>
  supportLinkFailed: boolean
  onSupportLinkClick: (event: React.MouseEvent<HTMLAnchorElement>) => void
  onOpenLegalDocument: (documentId: LegalDocumentId) => void
}

function getUpdateSummary(t: TFunction, state: UpdateState): string {
  switch (state.status) {
    case 'unsupported':
      return t('settings.updateUnsupported')
    case 'checking':
      return t('settings.updateChecking')
    case 'available':
      return t('settings.updateAvailable', { version: state.availableVersion ?? '' })
    case 'downloading':
      return state.progressPercent !== null
        ? t('settings.updateDownloadingProgress', { percent: state.progressPercent })
        : t('settings.updateDownloading')
    case 'downloaded':
      return t('settings.updateDownloaded', { version: state.availableVersion ?? '' })
    case 'up-to-date':
      return t('settings.updateUpToDate')
    case 'error':
      return state.message ?? t('settings.updateUnable')
    default:
      return t('settings.updateWaiting')
  }
}

function getUpdateStatusLabel(t: TFunction, status: UpdateState['status']): string {
  switch (status) {
    case 'unsupported': return t('settings.updateStatusUnsupported')
    case 'checking': return t('settings.updateStatusChecking')
    case 'available': return t('settings.updateStatusAvailable')
    case 'downloading': return t('settings.updateStatusDownloading')
    case 'downloaded': return t('settings.updateStatusDownloaded')
    case 'up-to-date': return t('settings.updateStatusUpToDate')
    case 'error': return t('settings.updateStatusError')
    case 'idle': return t('settings.updateStatusIdle')
  }
}

export function AboutSettings({
  privacyButtonRef,
  termsButtonRef,
  supportLinkFailed,
  onSupportLinkClick,
  onOpenLegalDocument,
}: AboutSettingsProps): React.ReactElement {
  const { t } = useTranslation()
  const currentVersion = useUpdateStore((s) => s.currentVersion)
  const availableVersion = useUpdateStore((s) => s.availableVersion)
  const updateStatus = useUpdateStore((s) => s.status)
  const progressPercent = useUpdateStore((s) => s.progressPercent)
  const updateMessage = useUpdateStore((s) => s.message)
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates)
  const installUpdate = useUpdateStore((s) => s.installUpdate)

  const updateState: UpdateState = {
    status: updateStatus,
    currentVersion,
    availableVersion,
    progressPercent,
    message: updateMessage,
  }

  const isChecking = updateStatus === 'checking'
  const isDownloading = updateStatus === 'downloading'
  const isRestartReady = updateStatus === 'downloaded'
  const canCheckForUpdates = !isChecking && !isDownloading

  return (
    <div className="space-y-6">
      <SettingsGroup>
        <SettingRow
          title={t('settings.currentVersion')}
          description={(
            <>
              <div className="tabular-nums">v{currentVersion}</div>
              {availableVersion && availableVersion !== currentVersion && (
                <div className="tabular-nums">{t('settings.latestFound', { version: availableVersion })}</div>
              )}
            </>
          )}
          control={(
            <span className="rounded-full border border-border-visible px-2.5 py-0.5 text-xs text-text-secondary">
              {getUpdateStatusLabel(t, updateStatus)}
            </span>
          )}
        >
          <p className="text-xs leading-5 text-text-secondary">{getUpdateSummary(t, updateState)}</p>

          {isDownloading && progressPercent !== null && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-bg-tertiary">
              <div
                className="h-full rounded-full bg-accent transition-[width]"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={settingsButtonClass}
              onClick={() => {
                void checkForUpdates()
              }}
              disabled={!canCheckForUpdates}
            >
              <RefreshCw size={14} className={isChecking ? 'animate-spin' : ''} aria-hidden="true" />
              <span>{isChecking ? t('settings.checking') : t('settings.checkForUpdates')}</span>
            </button>

            {isRestartReady && (
              <button
                type="button"
                className={primaryButtonClass}
                onClick={() => {
                  void installUpdate()
                }}
              >
                <Download size={14} aria-hidden="true" />
                <span>{t('settings.restartToInstall')}</span>
              </button>
            )}
          </div>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t('settings.supportAndReports')}>
        <div className="px-4 py-3">
          <p className="text-xs leading-5 text-text-secondary">{t('settings.supportDescription')}</p>
          <a
            href={SUPPORT_REPOSITORY_URL}
            onClick={onSupportLinkClick}
            className="mt-2 inline-flex max-w-full items-center gap-2 text-sm text-text-display underline underline-offset-4 hover:text-text-secondary"
          >
            <span className="break-all">{SUPPORT_REPOSITORY_URL}</span>
            <ExternalLink size={14} className="shrink-0" aria-hidden="true" />
          </a>
        </div>
        <div className="px-4 py-3">
          <p className="text-xs leading-5 text-text-secondary">{t('settings.publicReportsHint')}</p>
          <a
            href={`${SUPPORT_REPOSITORY_URL}/issues/new/choose`}
            onClick={onSupportLinkClick}
            className={`mt-3 ${settingsButtonClass}`}
          >
            <ExternalLink size={14} aria-hidden="true" />
            <span>{t('settings.reportBug')}</span>
          </a>
          {supportLinkFailed && (
            <p role="alert" className="mt-3 text-xs leading-5 text-text-secondary">{t('settings.supportLinkError')}</p>
          )}
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('settings.legalDocuments')} description={t('settings.legalDocumentsDescription')}>
        <div className="flex flex-wrap gap-2 px-4 py-3">
          <button
            ref={privacyButtonRef}
            type="button"
            className={settingsButtonClass}
            onClick={() => onOpenLegalDocument('privacy')}
          >
            <FileText size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
            <span>{t('settings.privacyPolicy')}</span>
          </button>
          <button
            ref={termsButtonRef}
            type="button"
            className={settingsButtonClass}
            onClick={() => onOpenLegalDocument('terms')}
          >
            <FileText size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
            <span>{t('settings.termsOfUse')}</span>
          </button>
        </div>
      </SettingsGroup>
    </div>
  )
}
