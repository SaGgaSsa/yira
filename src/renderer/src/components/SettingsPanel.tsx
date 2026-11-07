import { APP_THEMES, isLightColorPreset } from '@shared/appThemes'
import { CONFIGURABLE_SHORTCUT_IDS, DEFAULT_SHORTCUTS } from '@shared/shortcuts'
import type { ShortcutId } from '@shared/shortcuts'
import { getXtermTheme, resolveTerminalThemeId } from '@/utils/terminalTheme'
import React, { useEffect, useState, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
  ArrowLeft, Monitor, Moon, Sun, Type, Grid3x3, Globe, CodeXml, Info, RefreshCw, Download,
  LayoutGrid, Keyboard, Terminal, ExternalLink, FileText, Bot, BotMessageSquare, Check,
} from 'lucide-react'
import { createUserSettingsDraft, useSettingsStore } from '@/store/settingsStore'
import { useUpdateStore } from '@/store/updateStore'
import { getShortcutCatalog, SHORTCUT_LABEL_KEYS } from '@/utils/shortcutCatalog'
import { normalizeAccelerator } from '@/utils/shortcutResolver'
import { MOD_PANEL_PROMPT } from '@/utils/modPanelPrompt'
import type { AgentDetectionSnapshot, AgentProvider, AgentUsageSource, UpdateState, UserSettings, WindowBackgroundMaterial } from '@shared/types'
import { DEFAULT_USER_SETTINGS } from '@shared/types'
import type { TerminalThemeId } from '@shared/terminalThemes'
import { TERMINAL_THEMES } from '@shared/terminalThemes'
import {
  DEFAULT_INTERFACE_FONT_STACK,
  DEFAULT_MONO_FONT_STACK,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
} from '@shared/userSettings'
import type { LegalDocumentId } from './LegalDocuments'
import { FontFamilyPicker } from './FontFamilyPicker'
import { ShortcutInput } from './ShortcutInput'
import { agentProviderDetails } from './AgentUsageIndicator'
import { BotsSettings } from './BotsSettings'

const LegalDocuments = React.lazy(() => import('./LegalDocuments').then((module) => ({ default: module.LegalDocuments })))

export type SettingsSectionId =
  | 'appearance'
  | 'density'
  | 'canvas'
  | 'tiles'
  | 'terminal'
  | 'agents'
  | 'bots'
  | 'shortcuts'
  | 'browser'
  | 'advanced'
  | 'about'

interface SettingsPanelProps {
  open: boolean
  onClose: () => void
  onOpenJsonEditor: () => void
  initialSection?: SettingsSectionId
}

type ThemePreview = {
  themeId: UserSettings['themeId']
  appearance: UserSettings['appearance']
  terminalThemeId: TerminalThemeId
}

interface CompactSettingRowProps {
  title: string
  description?: string
  children: React.ReactNode
}

function CompactSettingRow({ title, description, children }: CompactSettingRowProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-border-visible bg-bg-secondary px-4 py-3">
      <div className="min-w-0">
        <div className="nd-label text-text-display">{title}</div>
        {description && <div className="mt-1 text-xs text-text-secondary">{description}</div>}
      </div>
      {children}
    </div>
  )
}

interface SegmentedControlOption<Value extends string> {
  value: Value
  label: string
  icon?: typeof Monitor
}

interface SegmentedControlProps<Value extends string> {
  value: Value
  options: ReadonlyArray<SegmentedControlOption<Value>>
  disabled?: boolean
  onChange: (value: Value) => void
}

function SegmentedControl<Value extends string>({ value, options, disabled = false, onChange }: SegmentedControlProps<Value>): React.ReactElement {
  return (
    <div className="inline-flex rounded-full border border-border p-0.5">
      {options.map((option) => {
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={disabled}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors disabled:opacity-40 ${
              value === option.value ? 'bg-bg-tertiary text-text-display' : 'text-text-secondary'
            }`}
            onClick={() => onChange(option.value)}
          >
            {Icon && <Icon size={13} aria-hidden="true" />}
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}

type CommittedTextInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string
  onCommit: (value: string) => void
}

// Keeps the typed text local and only hands it to the settings draft on blur or Enter.
// Escape reverts the text and is not allowed to reach the page-level handler that closes Settings.
function CommittedTextInput({ value, onCommit, onBlur, onKeyDown, ...inputProps }: CommittedTextInputProps): React.ReactElement {
  const [localValue, setLocalValue] = useState(value)

  useEffect(() => {
    setLocalValue(value)
  }, [value])

  const commit = () => {
    if (localValue !== value) onCommit(localValue)
  }

  return (
    <input
      {...inputProps}
      value={localValue}
      onChange={(event) => setLocalValue(event.target.value)}
      onBlur={(event) => {
        commit()
        onBlur?.(event)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.key === 'Enter') {
          commit()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          setLocalValue(value)
        }
      }}
    />
  )
}

const SETTINGS_AUTOSAVE_DELAY_MS = 200
const SAVED_INDICATOR_MS = 1500

type SaveStatus = 'idle' | 'saved' | 'error'

const serializeDraft = (settings: UserSettings): string => JSON.stringify(settings)

const SUPPORT_REPOSITORY_URL = 'https://github.com/SaGgaSsa/yira'

const AGENT_STATUS_MIN_VERSION = { claude: '2.1.295', codex: '0.163' } as const

const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId
  icon: typeof Monitor
}> = [
  { id: 'appearance', icon: Monitor },
  { id: 'density', icon: Type },
  { id: 'canvas', icon: Grid3x3 },
  { id: 'tiles', icon: LayoutGrid },
  { id: 'terminal', icon: Terminal },
  { id: 'agents', icon: Bot },
  { id: 'bots', icon: BotMessageSquare },
  { id: 'shortcuts', icon: Keyboard },
  { id: 'browser', icon: Globe },
  { id: 'advanced', icon: CodeXml },
  { id: 'about', icon: Info },
]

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

function getShortcutName(t: TFunction, id: ShortcutId): string {
  return t(SHORTCUT_LABEL_KEYS[id])
}

function getSectionLabel(t: TFunction, id: SettingsSectionId): string {
  switch (id) {
    case 'appearance': return t('settings.appearance')
    case 'density': return t('settings.fonts')
    case 'canvas': return t('settings.canvas')
    case 'tiles': return t('settings.tiles')
    case 'terminal': return t('settings.terminal')
    case 'agents': return t('settings.agents')
    case 'bots': return t('settings.bots')
    case 'shortcuts': return t('settings.shortcuts')
    case 'browser': return t('settings.browser')
    case 'advanced': return t('settings.advanced')
    case 'about': return t('settings.aboutAndUpdates')
  }
}

export function SettingsPanel({ open, onClose, onOpenJsonEditor, initialSection = 'appearance' }: SettingsPanelProps): React.ReactElement {
  const { t } = useTranslation()
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('appearance')
  const [agentHookMessages, setAgentHookMessages] = useState<Partial<Record<AgentProvider, string>>>({})
  const [modPanelPromptCopied, setModPanelPromptCopied] = useState(false)
  const [agentDetection, setAgentDetection] = useState<AgentDetectionSnapshot | null>(null)
  const [draft, setDraft] = useState<UserSettings>(() => createUserSettingsDraft(useSettingsStore.getState()))
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [supportLinkFailed, setSupportLinkFailed] = useState(false)
  const [backgroundMaterialSupported, setBackgroundMaterialSupported] = useState<WindowBackgroundMaterial[]>(['none'])
  const [legalDocument, setLegalDocument] = useState<LegalDocumentId | null>(null)
  const privacyDocumentButtonRef = useRef<HTMLButtonElement | null>(null)
  const termsDocumentButtonRef = useRef<HTMLButtonElement | null>(null)
  const restoreLegalDocumentFocusRef = useRef<LegalDocumentId | null>(null)
  // Last serialized value known to be persisted; the autosave effect compares the draft against it.
  const lastPersistedRef = useRef(serializeDraft(draft))
  const draftRef = useRef(draft)
  const savingRef = useRef(false)
  const savedIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Set while the theme preview writes to the store, so the external-change sync ignores it.
  const previewingThemeRef = useRef(false)
  const applySettings = useSettingsStore((s) => s.applySettings)
  const windowBackgroundMaterialRequiresRestart = useSettingsStore((s) => s.windowBackgroundMaterialRequiresRestart)

  const previewTheme = useCallback((patch: Partial<ThemePreview>) => {
    previewingThemeRef.current = true
    useSettingsStore.setState((state) => ({
      themeId: patch.themeId ?? state.themeId,
      appearance: patch.appearance ?? state.appearance,
      terminal: patch.terminalThemeId !== undefined
        ? { ...state.terminal, themeId: patch.terminalThemeId }
        : state.terminal,
    }))
    previewingThemeRef.current = false
  }, [])

  const language = draft.language
  const appearance = draft.appearance
  const interfaceFontSizePx = draft.interfaceFontSizePx
  const tileFontSizePx = draft.tileFontSizePx
  const showGrid = draft.showGrid
  const snapToGrid = draft.snapToGrid
  const gridSize = draft.gridSize
  const updateDiagnosticsEnabled = draft.updateDiagnosticsEnabled
  const browserHomeUrl = draft.browser.homeUrl
  const terminalAttentionEnabled = draft.terminal.attentionEnabled
  const agentAlertsEnabled = draft.terminal.agentAlertsEnabled
  const terminalThemeId = draft.terminal.themeId
  const attentionDelayEnabled = draft.notifications.attentionDelayEnabled
  const desktopAlertsEnabled = draft.notifications.desktopAlertsEnabled
  const tileCreationAvailability = draft.tiles.creationAvailability
  const setAgentEnabled = (provider: AgentUsageSource, enabled: boolean) => setDraft((current) => ({
    ...current,
    agents: { ...current.agents, [provider]: { enabled } },
  }))
  const setAppearance = (appearance: UserSettings['appearance']) => {
    setDraft((current) => ({ ...current, appearance }))
    previewTheme({ appearance })
  }
  const setThemeId = (themeId: UserSettings['themeId']) => {
    setDraft((current) => ({ ...current, themeId }))
    previewTheme({ themeId })
  }
  const setLanguage = (language: UserSettings['language']) => setDraft((current) => ({ ...current, language }))
  const setInterfaceFontSizePx = (interfaceFontSizePx: number) => setDraft((current) => ({ ...current, interfaceFontSizePx }))
  const setTileFontSizePx = (tileFontSizePx: number) => setDraft((current) => ({ ...current, tileFontSizePx }))
  const setInterfaceFontFamily = (interfaceFontFamily: string) => setDraft((current) => ({ ...current, interfaceFontFamily }))
  const setMonoFontFamily = (monoFontFamily: string) => setDraft((current) => ({ ...current, monoFontFamily }))
  const setShowGrid = (showGrid: boolean) => setDraft((current) => ({ ...current, showGrid }))
  const setSnapToGrid = (snapToGrid: boolean) => setDraft((current) => ({ ...current, snapToGrid }))
  const setGridSize = (gridSize: number) => setDraft((current) => ({
    ...current,
    gridSize: Math.max(8, Math.min(80, Math.round(gridSize))),
  }))
  const setUpdateDiagnosticsEnabled = (updateDiagnosticsEnabled: boolean) => setDraft((current) => ({ ...current, updateDiagnosticsEnabled }))
  const setBrowserHomeUrl = (homeUrl: string) => setDraft((current) => ({ ...current, browser: { homeUrl } }))
  const setTerminalAttentionEnabled = (attentionEnabled: boolean) => setDraft((current) => ({
    ...current,
    terminal: { ...current.terminal, attentionEnabled },
  }))
  const setAgentAlertsEnabled = (agentAlertsEnabled: boolean) => setDraft((current) => ({
    ...current,
    terminal: { ...current.terminal, agentAlertsEnabled },
  }))
  const setTerminalThemeId = (themeId: TerminalThemeId) => {
    setDraft((current) => ({
      ...current,
      terminal: { ...current.terminal, themeId },
    }))
    previewTheme({ terminalThemeId: themeId })
  }
  const setNotificationAttentionDelayEnabled = (attentionDelayEnabled: boolean) => setDraft((current) => ({
    ...current,
    notifications: { ...current.notifications, attentionDelayEnabled },
  }))
  const setDesktopAlertsEnabled = (desktopAlertsEnabled: boolean) => setDraft((current) => ({
    ...current,
    notifications: { ...current.notifications, desktopAlertsEnabled },
  }))
  const setTileCreationAvailable = (type: keyof UserSettings['tiles']['creationAvailability'], available: boolean) => setDraft((current) => ({
    ...current,
    tiles: {
      creationAvailability: {
        ...DEFAULT_USER_SETTINGS.tiles.creationAvailability,
        ...current.tiles.creationAvailability,
        [type]: available,
      },
    },
  }))
  const updateDraftShortcut = (id: ShortcutId, accelerator: string) => setDraft((current) => ({
    ...current,
    shortcuts: { ...current.shortcuts, [id]: accelerator },
  }))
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

  useEffect(() => {
    if (!open) return
    setActiveSection(initialSection)
    const freshDraft = createUserSettingsDraft(useSettingsStore.getState())
    lastPersistedRef.current = serializeDraft(freshDraft)
    draftRef.current = freshDraft
    setDraft(freshDraft)
    setSaveStatus('idle')
    setSupportLinkFailed(false)
    setLegalDocument(null)
    restoreLegalDocumentFocusRef.current = null
    void window.electron.window.getBackgroundMaterialState()
      .then((state) => setBackgroundMaterialSupported(state.supported))
      .catch(() => setBackgroundMaterialSupported(['none']))
  }, [initialSection, open])

  // Persists the latest draft. Saves are serialized: while one runs, newer edits are picked up by the loop.
  const flushSave = useCallback(async () => {
    if (savingRef.current) return
    savingRef.current = true
    try {
      while (true) {
        const snapshot = draftRef.current
        const serialized = serializeDraft(snapshot)
        if (serialized === lastPersistedRef.current) break
        try {
          await applySettings(snapshot)
        } catch (error) {
          console.error('[SettingsPanel] Failed to save settings:', error)
          setSaveStatus('error')
          break
        }
        lastPersistedRef.current = serialized
        setSaveStatus('saved')
        if (savedIndicatorTimerRef.current) clearTimeout(savedIndicatorTimerRef.current)
        savedIndicatorTimerRef.current = setTimeout(() => {
          setSaveStatus((status) => (status === 'saved' ? 'idle' : status))
        }, SAVED_INDICATOR_MS)
        if (draftRef.current === snapshot) {
          // applySettings normalizes values (trimmed text, default URL); show what was actually stored.
          const stored = createUserSettingsDraft(useSettingsStore.getState())
          const storedSerialized = serializeDraft(stored)
          lastPersistedRef.current = storedSerialized
          if (storedSerialized !== serialized) {
            draftRef.current = stored
            setDraft(stored)
          }
        }
      }
    } finally {
      savingRef.current = false
    }
  }, [applySettings])

  const flushSaveRef = useRef(flushSave)
  flushSaveRef.current = flushSave

  useEffect(() => {
    if (!open) return
    draftRef.current = draft
    if (serializeDraft(draft) === lastPersistedRef.current) return
    const timer = setTimeout(() => void flushSaveRef.current(), SETTINGS_AUTOSAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [draft, open])

  // Flush pending edits when the page closes or unmounts.
  useEffect(() => {
    if (!open) return
    return () => {
      void flushSaveRef.current()
    }
  }, [open])

  useEffect(() => {
    return () => {
      if (savedIndicatorTimerRef.current) clearTimeout(savedIndicatorTimerRef.current)
    }
  }, [])

  // Pick up settings changed elsewhere, as long as nothing local is pending or in flight.
  useEffect(() => {
    if (!open) return
    return useSettingsStore.subscribe((state) => {
      if (previewingThemeRef.current || savingRef.current) return
      if (serializeDraft(draftRef.current) !== lastPersistedRef.current) return
      const external = createUserSettingsDraft(state)
      const serialized = serializeDraft(external)
      if (serialized === lastPersistedRef.current) return
      lastPersistedRef.current = serialized
      draftRef.current = external
      setDraft(external)
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    void window.electron.agents.detect().then(setAgentDetection).catch(() => setAgentDetection(null))
  }, [open])

  useEffect(() => {
    const documentToRestore = restoreLegalDocumentFocusRef.current
    if (legalDocument !== null || !documentToRestore) return
    restoreLegalDocumentFocusRef.current = null
    requestAnimationFrame(() => {
      const buttonRef = documentToRestore === 'privacy' ? privacyDocumentButtonRef : termsDocumentButtonRef
      buttonRef.current?.focus()
    })
  }, [legalDocument])

  const handleSupportLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    setSupportLinkFailed(false)
    void window.electron.shell.openExternal(event.currentTarget.href).catch(() => {
      setSupportLinkFailed(true)
    })
  }

  const handleClose = useCallback(() => {
    void flushSaveRef.current()
    onClose()
  }, [onClose])

  const handleOpenJsonEditor = useCallback(() => {
    void flushSaveRef.current()
    onOpenJsonEditor()
  }, [onOpenJsonEditor])

  const handleLegalDocumentBack = useCallback(() => {
    restoreLegalDocumentFocusRef.current = legalDocument
    setLegalDocument(null)
  }, [legalDocument])

  if (!open) return null as unknown as React.ReactElement

  const activeMeta = SETTINGS_SECTIONS.find((section) => section.id === activeSection) ?? SETTINGS_SECTIONS[0]
  const ActiveSectionIcon = activeMeta.icon

  const renderActiveSection = (): React.ReactElement => {
    if (legalDocument) {
      return (
        <React.Suspense fallback={null}>
          <LegalDocuments documentId={legalDocument} onBack={handleLegalDocumentBack} />
        </React.Suspense>
      )
    }

    if (activeSection === 'appearance') {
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
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.appearance')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.theme')}</h3>
            </div>
          </div>

          <div className="mb-4">
            <p className="text-sm text-text-secondary">{t('settings.appThemeDescription')}</p>
            <p className="mt-1 text-sm text-text-secondary">{t('settings.themePreviewHint')}</p>
          </div>

          <div className="space-y-4">
            {themeGroups.map((group) => (
              <div key={group.label}>
                <div className="nd-label mb-2 text-text-secondary">{group.label}</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                  {group.themes.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      aria-pressed={draft.themeId === theme.id}
                      onClick={() => setThemeId(theme.id)}
                      className={`rounded-[14px] border p-2 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive) ${
                        draft.themeId === theme.id
                          ? 'border-text-display ring-1 ring-text-display'
                          : 'border-border-visible hover:border-text-secondary'
                      }`}
                      style={{ background: theme.tokens['--surface'], color: theme.tokens['--text-primary'] }}
                    >
                      <span className="flex h-5 overflow-hidden rounded-[8px]" aria-hidden="true">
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

          <div className="mt-4 space-y-3">
            <CompactSettingRow title={t('settings.mode')} description={t('settings.defaultAppearanceDescription')}>
              <SegmentedControl
                value={appearance}
                disabled={draft.themeId !== 'default'}
                onChange={setAppearance}
                options={[
                  { value: 'dark', icon: Moon, label: t('settings.dark') },
                  { value: 'light', icon: Sun, label: t('settings.light') },
                  { value: 'system', icon: Monitor, label: t('settings.system') },
                ]}
              />
            </CompactSettingRow>
            <div>
              <CompactSettingRow
                title={t('settings.windowBackgroundEffect')}
                description={backgroundMaterialSupported.length === 1 ? t('settings.requiresWindows11') : undefined}
              >
                <SegmentedControl
                  value={windowBackgroundMaterial}
                  disabled={backgroundMaterialSupported.length === 1}
                  onChange={(value) => setDraft((current) => ({ ...current, windowBackgroundMaterial: value }))}
                  options={windowBackgroundOptions}
                />
              </CompactSettingRow>
              {backgroundMaterialSupported.includes('translucent') && (
                <div className="mt-2 space-y-1 px-1 text-xs text-text-secondary">
                  <p>{t('settings.windowBackgroundRequiresRestart')}</p>
                  {windowBackgroundMaterialRequiresRestart && (
                    <p>{t('settings.windowBackgroundAppliedAfterRestart')}</p>
                  )}
                  <p>{t('settings.windowBackgroundBlurHelp')}</p>
                </div>
              )}
            </div>
            <CompactSettingRow title={t('settings.language')} description={t('settings.languageDescription')}>
              <SegmentedControl
                value={language}
                onChange={setLanguage}
                options={[
                  { value: 'en', label: t('settings.english') },
                  { value: 'es', label: t('settings.spanish') },
                ]}
              />
            </CompactSettingRow>
          </div>
        </section>
      )
    }

    if (activeSection === 'density') {
      const renderFontSlider = (
        label: string,
        value: number,
        onChange: (size: number) => void,
      ) => (
        <label className="block rounded-[20px] border border-border-visible bg-bg-secondary px-4 py-4">
          <span className="flex items-center justify-between gap-4">
            <span className="nd-label text-text-display">{label}</span>
            <span className="font-mono text-sm text-text-secondary">{value}px</span>
          </span>
          <input
            className="mt-5 w-full accent-(--text-display)"
            type="range"
            min={MIN_FONT_SIZE_PX}
            max={MAX_FONT_SIZE_PX}
            step={1}
            value={value}
            onChange={(event) => onChange(Number(event.target.value))}
          />
        </label>
      )

      const renderFontFamilyPicker = (
        label: string,
        value: string,
        bundledName: string,
        fallbackStack: string,
        monospaceOnly: boolean,
        onChange: (family: string) => void,
      ) => (
        <CompactSettingRow title={label}>
          <FontFamilyPicker
            value={value}
            bundledName={bundledName}
            fallbackStack={fallbackStack}
            monospaceOnly={monospaceOnly}
            ariaLabel={label}
            onChange={onChange}
          />
        </CompactSettingRow>
      )

      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.fonts')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.fontsSectionTitle')}</h3>
            </div>
          </div>

          <div className="space-y-3">
            {renderFontSlider(t('settings.interfaceFontSize'), interfaceFontSizePx, setInterfaceFontSizePx)}
            {renderFontSlider(t('settings.tileContentFontSize'), tileFontSizePx, setTileFontSizePx)}
          </div>

          <div className="mt-6">
            <div className="nd-label text-text-secondary">{t('settings.fontFamily')}</div>
            <p className="mt-1 text-sm text-text-secondary">{t('settings.fontFamilyDescription')}</p>
            <div className="mt-3 space-y-3">
              {renderFontFamilyPicker(
                t('settings.interfaceFontFamily'),
                draft.interfaceFontFamily,
                'Saira',
                DEFAULT_INTERFACE_FONT_STACK,
                false,
                setInterfaceFontFamily,
              )}
              {renderFontFamilyPicker(
                t('settings.monoFontFamily'),
                draft.monoFontFamily,
                'IBM Plex Mono',
                DEFAULT_MONO_FONT_STACK,
                true,
                setMonoFontFamily,
              )}
            </div>
          </div>
        </section>
      )
    }

    if (activeSection === 'canvas') {
      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.canvas')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.gridAndSnapping')}</h3>
            </div>
          </div>

          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4">
              <span className="nd-label text-text-secondary">{t('settings.gridVisible')}</span>
              <input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-4">
              <span className="nd-label text-text-secondary">{t('settings.snapEnabled')}</span>
              <input type="checkbox" checked={snapToGrid} onChange={(event) => setSnapToGrid(event.target.checked)} />
            </label>
            <label className="block">
              <span className="nd-label mb-2 block text-text-secondary">{t('settings.gridSize')}</span>
              <input
                className="w-full rounded-full border border-border-visible bg-bg-primary px-4 py-3 font-mono text-sm text-text-display outline-hidden"
                type="number"
                min={8}
                max={80}
                step={2}
                value={gridSize}
                onChange={(event) => setGridSize(Number(event.target.value))}
              />
            </label>
          </div>
        </section>
      )
    }

    if (activeSection === 'bots') {
      const enabledProviders = (['claude', 'codex'] as const).filter((provider) => draft.agents[provider].enabled === true)
      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <BotMessageSquare size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.bots')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('bots.title')}</h3>
            </div>
          </div>
          <BotsSettings enabledProviders={enabledProviders} />
        </section>
      )
    }

    if (activeSection === 'agents') {
      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <Bot size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.agents')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.agentIntegrations')}</h3>
            </div>
          </div>
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <span>
                <span className="nd-label block text-text-display">{t('settings.agentAlerts')}</span>
                <span className="mt-2 block text-sm leading-6 text-text-secondary">
                  {t('settings.agentAlertsDescription')}
                </span>
              </span>
              <input
                type="checkbox"
                checked={agentAlertsEnabled}
                onChange={(event) => setAgentAlertsEnabled(event.target.checked)}
              />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <span>
                <span className="nd-label block text-text-display">{t('settings.desktopAlerts')}</span>
                <span className="mt-2 block text-sm leading-6 text-text-secondary">
                  {t('settings.desktopAlertsDescription')}
                </span>
              </span>
              <input
                type="checkbox"
                checked={desktopAlertsEnabled}
                onChange={(event) => setDesktopAlertsEnabled(event.target.checked)}
              />
            </label>
            {(['claude', 'codex'] as const).map((provider) => {
              const detection = agentDetection?.[provider]
              const enabled = draft.agents[provider].enabled
              const busy = !detection?.installed && !enabled
              const removeHooks = async () => {
                try {
                  const result = await window.electron.settings.uninstallAgentHooks(provider)
                  setAgentHookMessages((messages) => ({ ...messages, [provider]: result.message }))
                  setAgentDetection(await window.electron.agents.detect())
                } catch (error) {
                  setAgentHookMessages((messages) => ({ ...messages, [provider]: String(error) }))
                }
              }
              return (
                <article
                  key={provider}
                  className="rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4"
                >
                  <div className="flex items-center gap-3">
                    <img
                      className="size-7 object-contain"
                      src={agentProviderDetails[provider].logoPath}
                      alt=""
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <h4 className="nd-label text-text-display">
                        {agentProviderDetails[provider].label}
                      </h4>
                      <p className="mt-1 text-xs text-text-secondary">
                        {detection
                          ? detection.installed
                            ? t('settings.agentInstalled', {
                              path: provider === 'claude' ? '~/.claude' : '~/.codex',
                            })
                            : t('settings.agentNotInstalled')
                          : t('settings.agentDetecting')}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={`${agentProviderDetails[provider].label} ${t('settings.enableAgent')}`}
                      checked={enabled}
                      disabled={busy}
                      onChange={(event) => setAgentEnabled(provider, event.target.checked)}
                    />
                  </div>
                  {enabled ? (
                    <div className="mt-4 border-t border-border pt-3">
                      <p className="text-xs text-text-secondary">
                        {t('settings.agentStatusRequirement', { version: AGENT_STATUS_MIN_VERSION[provider] })}
                      </p>
                      {detection?.hooksInstalled && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="mr-auto text-xs text-text-secondary">
                            {t('settings.legacyHooksFound')}
                          </span>
                          <button
                            type="button"
                            className="rounded-full border border-border-visible px-3 py-1.5 text-xs text-text-secondary"
                            onClick={() => void removeHooks()}
                          >
                            {t('settings.legacyHooksRemove')}
                          </button>
                        </div>
                      )}
                      {agentHookMessages[provider] && (
                        <p className="mt-2 text-xs text-text-secondary" role="status">
                          {agentHookMessages[provider]}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-text-secondary">{t('settings.agentDisabled')}</p>
                  )}
                </article>
              )
            })}
            <article className="rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <div className="flex items-center gap-3">
                <img
                  className="size-7 object-contain"
                  src={agentProviderDetails.opencode.logoPath}
                  alt=""
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <h4 className="nd-label text-text-display">{agentProviderDetails.opencode.label}</h4>
                  <p className="mt-1 text-xs text-text-secondary">
                    {agentDetection
                      ? agentDetection.opencode.installed
                        ? t('settings.agentInstalled', { path: '~/.local/share/opencode' })
                        : t('settings.agentNotInstalled')
                      : t('settings.agentDetecting')}
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label={`${agentProviderDetails.opencode.label} ${t('settings.enableAgent')}`}
                  checked={draft.agents.opencode?.enabled === true}
                  disabled={!agentDetection?.opencode.installed && draft.agents.opencode?.enabled !== true}
                  onChange={(event) => setAgentEnabled('opencode', event.target.checked)}
                />
              </div>
              <p className="mt-3 text-xs text-text-secondary">
                {draft.agents.opencode?.enabled === true ? t('settings.agentUsageOnly') : t('settings.agentDisabled')}
              </p>
            </article>
            <article className="rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h4 className="nd-label text-text-display">{t('settings.worktreesDirectory')}</h4>
                  <p className="mt-2 text-sm leading-6 text-text-secondary">{t('settings.worktreesDirectoryDescription')}</p>
                  <p className="mt-2 break-all font-mono text-xs text-text-primary">
                    {draft.worktreesDirectory || t('settings.worktreesDirectoryDefault')}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {draft.worktreesDirectory && (
                    <button
                      type="button"
                      className="rounded-full border border-border-visible px-3 py-1.5 text-xs text-text-secondary"
                      onClick={() => setDraft((current) => ({ ...current, worktreesDirectory: '' }))}
                    >
                      {t('settings.worktreesDirectoryReset')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-full border border-border-visible px-3 py-1.5 text-xs text-text-display"
                    onClick={() => {
                      void window.electron.files.selectFolder(draft.worktreesDirectory || undefined).then((folder) => {
                        if (!folder) return
                        setDraft((current) => ({ ...current, worktreesDirectory: folder.path }))
                      })
                    }}
                  >
                    {t('settings.worktreesDirectoryChoose')}
                  </button>
                </div>
              </div>
            </article>
            <article className="rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h4 className="nd-label text-text-display">{t('settings.modPanels')}</h4>
                  <p className="mt-2 text-sm leading-6 text-text-secondary">{t('settings.modPanelsDescription')}</p>
                  <p className="mt-2 text-sm leading-6 text-text-secondary">{t('settings.modPanelsSteps')}</p>
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded-full border border-border-visible px-3 py-1.5 text-xs text-text-display"
                  onClick={() => {
                    void window.electron.clipboard.writeText(MOD_PANEL_PROMPT).then(() => setModPanelPromptCopied(true))
                  }}
                >
                  {modPanelPromptCopied ? t('settings.modPanelPromptCopied') : t('settings.copyModPanelPrompt')}
                </button>
              </div>
              <details className="mt-3 border-t border-border pt-3">
                <summary className="cursor-pointer text-xs text-text-secondary hover:text-text-display">
                  {t('settings.showModPanelPrompt')}
                </summary>
                <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-bg-tertiary p-3 font-mono text-xs text-text-secondary">
                  {MOD_PANEL_PROMPT}
                </pre>
              </details>
            </article>
          </div>
        </section>
      )
    }

    if (activeSection === 'advanced') {
      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.advanced')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.workspaceInternals')}</h3>
            </div>
          </div>

          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <span>
                <span className="nd-label block text-text-display">{t('settings.updateDiagnostics')}</span>
                <span className="mt-2 block text-sm leading-6 text-text-secondary">{t('settings.updateDiagnosticsDescription')}</span>
              </span>
              <input
                type="checkbox"
                checked={updateDiagnosticsEnabled}
                onChange={(event) => setUpdateDiagnosticsEnabled(event.target.checked)}
              />
            </label>

            <button
              className="flex w-full items-center justify-between rounded-full border border-border-visible px-4 py-3 text-left transition-colors hover:border-text-secondary"
              onClick={handleOpenJsonEditor}
            >
              <span className="nd-label text-text-display">{t('settings.openRawCanvasJson')}</span>
              <span className="nd-caption text-text-secondary">[ {t('common.edit')} ]</span>
            </button>
          </div>
        </section>
      )
    }

    if (activeSection === 'tiles') {
      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.tiles')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.notificationsAndCreation')}</h3>
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
              <span>
                <span className="nd-label block text-text-display">{t('settings.delayTimerNativeAttention')}</span>
                <span className="mt-2 block text-sm leading-6 text-text-secondary">{t('settings.delayTimerNativeAttentionDescription')}</span>
              </span>
              <input
                type="checkbox"
                checked={attentionDelayEnabled}
                onChange={(event) => setNotificationAttentionDelayEnabled(event.target.checked)}
              />
            </label>

            {([
              { type: 'agent' as const, label: t('tile.agent') },
              { type: 'note' as const, label: t('tile.note') },
              { type: 'browser' as const, label: t('tile.browser') },
              { type: 'timer' as const, label: t('tile.timer') },
            ]).map(({ type, label }) => (
              <label
                key={type}
                className="flex items-center justify-between gap-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4"
              >
                <span className="nd-label text-text-display">{label}</span>
                <input
                  type="checkbox"
                  checked={tileCreationAvailability[type]}
                  onChange={(event) => setTileCreationAvailable(type, event.target.checked)}
                />
              </label>
            ))}
          </div>
        </section>
      )
    }

    if (activeSection === 'browser') {
      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.browser')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.defaultStartPage')}</h3>
            </div>
          </div>

          <label className="block">
            <span className="nd-label mb-2 block text-text-secondary">{t('settings.homeUrl')}</span>
            <CommittedTextInput
              className="w-full rounded-full border border-border-visible bg-bg-primary px-4 py-3 font-mono text-sm text-text-display outline-hidden"
              value={browserHomeUrl}
              onCommit={setBrowserHomeUrl}
              spellCheck={false}
            />
          </label>
        </section>
      )
    }

    if (activeSection === 'terminal') {
      const followLight = draft.themeId === 'default'
        && (draft.appearance === 'light' || (draft.appearance === 'system' && !window.matchMedia('(prefers-color-scheme: dark)').matches))

      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.terminal')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.themeAndActivity')}</h3>
            </div>
          </div>

          <p className="mb-4 text-sm text-text-secondary">{t('settings.themePreviewHint')}</p>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {TERMINAL_THEMES.map((theme) => {
                const colors = getXtermTheme(resolveTerminalThemeId(theme.id, draft.themeId, followLight))
                const isActive = terminalThemeId === theme.id

                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={isActive}
                    className={`rounded-[14px] border bg-bg-primary p-1.5 text-left transition-colors ${
                      isActive ? 'border-text-display ring-1 ring-text-display' : 'border-border-visible hover:border-text-secondary'
                    }`}
                    onClick={() => setTerminalThemeId(theme.id)}
                  >
                    <span
                      className="flex h-9 items-center gap-1.5 rounded-[10px] px-2 font-mono text-[11px]"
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

            <label className="flex items-center justify-between gap-4 rounded-[16px] border border-border-visible bg-bg-secondary px-4 py-3">
              <span>
                <span className="nd-label block text-text-display">{t('settings.terminalActivity')}</span>
                <span className="mt-1 block text-xs leading-5 text-text-secondary">{t('settings.terminalActivityDescription')}</span>
              </span>
              <input
                type="checkbox"
                checked={terminalAttentionEnabled}
                onChange={(event) => setTerminalAttentionEnabled(event.target.checked)}
              />
            </label>
          </div>
        </section>
      )
    }

    if (activeSection === 'shortcuts') {
      const shortcutsAreDefault = CONFIGURABLE_SHORTCUT_IDS.every(
        (id) => normalizeAccelerator(draft.shortcuts[id]) === normalizeAccelerator(DEFAULT_SHORTCUTS[id]),
      )

      return (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <ActiveSectionIcon size={16} className="text-text-secondary" />
            <div>
              <div className="nd-label text-text-secondary">{t('settings.shortcuts')}</div>
              <h3 className="mt-1 text-xl text-text-display">{t('settings.keyboardShortcutCatalog')}</h3>
            </div>
            <button
              type="button"
              className="ml-auto shrink-0 whitespace-nowrap rounded-full border border-border-visible px-2.5 py-1 text-xs text-text-secondary transition-colors hover:text-text-display disabled:opacity-40"
              disabled={shortcutsAreDefault}
              onClick={() => setDraft((current) => ({ ...current, shortcuts: { ...DEFAULT_SHORTCUTS } }))}
            >
              {t('settings.resetAllShortcuts')}
            </button>
          </div>

          <p className="mb-4 text-sm text-text-secondary">{t('settings.shortcutsHelp')}</p>

          <div className="space-y-4">
            {getShortcutCatalog(draft.shortcuts).map((group) => (
              <div key={group.labelKey} className="rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
                <div className="nd-label text-text-display">{t(group.labelKey)}</div>
                <div className="mt-3 divide-y divide-border">
                  {group.items.map((item) => {
                    const shortcutId = item.id
                    if (shortcutId) {
                      return (
                        <ShortcutInput
                          key={`${group.labelKey}-${shortcutId}`}
                          shortcutId={shortcutId}
                          inputId={`shortcut-${shortcutId}`}
                          label={t(item.labelKey)}
                          shortcuts={draft.shortcuts}
                          onChange={(accelerator) => updateDraftShortcut(shortcutId, accelerator)}
                          getShortcutName={(id) => getShortcutName(t, id)}
                        />
                      )
                    }
                    return (
                      <div key={`${group.labelKey}-${item.keys}`} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <span className="text-sm leading-6 text-text-secondary">{t(item.labelKey)}</span>
                        <kbd className="shrink-0 px-3 py-1 font-mono text-xs text-text-secondary">
                          {item.keys}
                        </kbd>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )
    }

    return (
      <section>
        <div className="mb-5 flex items-center gap-3">
          <ActiveSectionIcon size={16} className="text-text-secondary" />
          <div>
            <div className="nd-label text-text-secondary">{t('settings.aboutAndUpdates')}</div>
            <h3 className="mt-1 text-xl text-text-display">{t('settings.versionAndReleases')}</h3>
          </div>
        </div>

        <div className="rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="nd-label text-text-secondary">{t('settings.currentVersion')}</div>
              <div className="mt-2 font-mono text-sm text-text-display">v{currentVersion}</div>
              {availableVersion && availableVersion !== currentVersion && (
                <div className="mt-2 font-mono text-xs text-text-secondary">{t('settings.latestFound', { version: availableVersion })}</div>
              )}
            </div>
            <div className="nd-caption text-text-secondary">[ {getUpdateStatusLabel(t, updateStatus)} ]</div>
          </div>

          <p className="mt-4 text-sm leading-6 text-text-secondary">{getUpdateSummary(t, updateState)}</p>

          {isDownloading && progressPercent !== null && (
            <div className="mt-4">
              <div className="h-2 overflow-hidden rounded-full bg-bg-secondary">
                <div
                  className="h-full rounded-full bg-text-display transition-[width]"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              className="inline-flex items-center gap-2 rounded-full border border-border-visible px-4 py-2 text-sm text-text-display transition-colors hover:border-text-secondary disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => {
                void checkForUpdates()
              }}
              disabled={!canCheckForUpdates}
            >
              <RefreshCw size={14} className={isChecking ? 'animate-spin' : ''} />
              <span>{isChecking ? t('settings.checking') : t('settings.checkForUpdates')}</span>
            </button>

            {isRestartReady && (
              <button
                className="inline-flex items-center gap-2 rounded-full border border-text-display px-4 py-2 text-sm text-text-display transition-colors hover:bg-bg-secondary"
                onClick={() => {
                  void installUpdate()
                }}
              >
                <Download size={14} />
                <span>{t('settings.restartToInstall')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
          <h4 className="nd-label text-text-display">{t('settings.supportAndReports')}</h4>
          <p className="mt-3 text-sm leading-6 text-text-secondary">{t('settings.supportDescription')}</p>
          <a
            href={SUPPORT_REPOSITORY_URL}
            onClick={handleSupportLinkClick}
            className="mt-3 inline-flex max-w-full items-center gap-2 text-sm text-text-display underline underline-offset-4 hover:text-text-secondary"
          >
            <span className="break-all">{SUPPORT_REPOSITORY_URL}</span>
            <ExternalLink size={14} className="shrink-0" aria-hidden="true" />
          </a>
          <p className="mt-3 text-sm leading-6 text-text-secondary">{t('settings.publicReportsHint')}</p>
          <a
            href={`${SUPPORT_REPOSITORY_URL}/issues/new/choose`}
            onClick={handleSupportLinkClick}
            className="mt-4 inline-flex items-center gap-2 rounded-full border border-border-visible px-4 py-2 text-sm text-text-display transition-colors hover:border-text-secondary"
          >
            <ExternalLink size={14} aria-hidden="true" />
            <span>{t('settings.reportBug')}</span>
          </a>
          {supportLinkFailed && (
            <p role="alert" className="mt-3 text-sm text-text-secondary">{t('settings.supportLinkError')}</p>
          )}
        </div>

        <div className="mt-4 rounded-[20px] border border-border-visible bg-bg-primary px-4 py-4">
          <h4 className="nd-label text-text-display">{t('settings.legalDocuments')}</h4>
          <p className="mt-3 text-sm leading-6 text-text-secondary">{t('settings.legalDocumentsDescription')}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button
              ref={privacyDocumentButtonRef}
              type="button"
              className="flex items-center gap-3 rounded-[16px] border border-border-visible px-4 py-3 text-left text-sm text-text-display transition-colors hover:border-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive)"
              onClick={() => {
                setLegalDocument('privacy')
              }}
            >
              <FileText size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
              <span>{t('settings.privacyPolicy')}</span>
            </button>
            <button
              ref={termsDocumentButtonRef}
              type="button"
              className="flex items-center gap-3 rounded-[16px] border border-border-visible px-4 py-3 text-left text-sm text-text-display transition-colors hover:border-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--interactive)"
              onClick={() => {
                setLegalDocument('terms')
              }}
            >
              <FileText size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
              <span>{t('settings.termsOfUse')}</span>
            </button>
          </div>
        </div>
      </section>
    )
  }

  return createPortal(
    <div
      className="fixed inset-0 z-10000 flex flex-col bg-bg-primary"
      role="dialog"
      aria-modal="true"
      aria-labelledby="general-settings-title"
      tabIndex={-1}
      autoFocus
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        handleClose()
      }}
    >
      <header className="window-titlebar flex shrink-0 items-center gap-2 border-b border-border">
        <button
          type="button"
          aria-label={t('common.back')}
          className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-display"
          onClick={handleClose}
        >
          <ArrowLeft size={16} />
        </button>
        <h2 id="general-settings-title" className="text-sm text-text-display">{t('settings.pageTitle')}</h2>
        <div className="ml-auto text-xs" role="status">
          {saveStatus === 'saved' && <span className="text-text-secondary">{t('settings.saved')}</span>}
          {saveStatus === 'error' && <span className="text-danger">{t('settings.saveFailed')}</span>}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border p-2">
          {SETTINGS_SECTIONS.map(({ id, icon: Icon }) => {
            const isActive = activeSection === id

            return (
              <button
                key={id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors ${
                  isActive
                    ? 'bg-bg-secondary text-text-display'
                    : 'text-text-secondary hover:bg-bg-secondary/60 hover:text-text-display'
                }`}
                onClick={() => {
                  setLegalDocument(null)
                  setActiveSection(id)
                }}
              >
                <Icon size={14} className="shrink-0" />
                <span className="truncate">{getSectionLabel(t, id)}</span>
              </button>
            )
          })}
        </aside>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className={`mx-auto w-full px-8 py-8 ${activeSection === 'bots' ? 'max-w-[1280px]' : 'max-w-[760px]'}`}>
            {renderActiveSection()}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
