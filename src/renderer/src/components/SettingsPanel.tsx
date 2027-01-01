import { DEFAULT_SHORTCUTS } from '@shared/shortcuts'
import type { ShortcutId } from '@shared/shortcuts'
import React, { useEffect, useLayoutEffect, useState, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
  Monitor, Type, Grid3x3, Globe, CodeXml, Info,
  LayoutGrid, Keyboard, Terminal, Bot, BotMessageSquare, ClipboardList, Database,
} from 'lucide-react'
import { createUserSettingsDraft, useSettingsStore } from '@/store/settingsStore'
import { leaveUnsavedChanges } from '@/hooks/useUnsavedChanges'
import { MOD_PANEL_PROMPT } from '@/utils/modPanelPrompt'
import { windowBufferRegistry } from '@/utils/windowBufferRegistry'
import type { AgentDetectionSnapshot, AgentProvider, AgentUsageSource, UserSettings, WindowBackgroundMaterial } from '@shared/types'
import { DEFAULT_USER_SETTINGS } from '@shared/types'
import type { TerminalThemeId } from '@shared/terminalThemes'
import type { LegalDocumentId } from './LegalDocuments'
import { BotsSettings } from './BotsSettings'
import { SettingsNav } from './settings/SettingsNav'
import { SettingRow, SettingsGroup, SwitchRow, settingsButtonClass, settingsFieldClass } from './settings/controls'
import { AboutSettings } from './settings/AboutSettings'
import { AgentsSettings } from './settings/AgentsSettings'
import { AppearanceSettings } from './settings/AppearanceSettings'
import { EnvironmentsSettings } from './settings/EnvironmentsSettings'
import { FontsSettings } from './settings/FontsSettings'
import { ShortcutsSettings } from './settings/ShortcutsSettings'
import { TerminalSettings } from './settings/TerminalSettings'
import { WorkSettings } from './settings/WorkSettings'

const LegalDocuments = React.lazy(() => import('./LegalDocuments').then((module) => ({ default: module.LegalDocuments })))

export type SettingsSectionId =
  | 'appearance'
  | 'density'
  | 'canvas'
  | 'tiles'
  | 'terminal'
  | 'agents'
  | 'bots'
  | 'environments'
  | 'work'
  | 'shortcuts'
  | 'browser'
  | 'advanced'
  | 'about'

interface SettingsPanelProps {
  onClose: () => void
  onOpenJsonEditor: () => void
  initialSection?: SettingsSectionId
}

type ThemePreview = {
  themeId: UserSettings['themeId']
  appearance: UserSettings['appearance']
  terminalThemeId: TerminalThemeId
}

type CommittedTextInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string
  onCommit: (value: string) => void
  /** Holds the commit of the text on screen, for when Settings goes away before the field loses focus. */
  commitRef: React.RefObject<(() => void) | null>
}

// Keeps the typed text local and only hands it to the settings draft on blur or Enter.
// Escape reverts the text and is not allowed to reach the page-level handler that closes Settings.
function CommittedTextInput({ value, onCommit, commitRef, onBlur, onKeyDown, ...inputProps }: CommittedTextInputProps): React.ReactElement {
  const [localValue, setLocalValue] = useState(value)

  useEffect(() => {
    setLocalValue(value)
  }, [value])

  const commit = () => {
    if (localValue !== value) onCommit(localValue)
  }

  useLayoutEffect(() => {
    commitRef.current = commit
    return () => {
      commitRef.current = null
    }
  })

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
  { id: 'environments', icon: Database },
  { id: 'work', icon: ClipboardList },
  { id: 'shortcuts', icon: Keyboard },
  { id: 'browser', icon: Globe },
  { id: 'advanced', icon: CodeXml },
  { id: 'about', icon: Info },
]

function getSectionLabel(t: TFunction, id: SettingsSectionId): string {
  switch (id) {
    case 'appearance': return t('settings.appearance')
    case 'density': return t('settings.fonts')
    case 'canvas': return t('settings.canvas')
    case 'tiles': return t('settings.tiles')
    case 'terminal': return t('settings.terminal')
    case 'agents': return t('settings.agents')
    case 'bots': return t('settings.bots')
    case 'environments': return t('environments.title')
    case 'work': return t('work.title')
    case 'shortcuts': return t('settings.shortcuts')
    case 'browser': return t('settings.browser')
    case 'advanced': return t('settings.advanced')
    case 'about': return t('settings.aboutAndUpdates')
  }
}

export function SettingsPanel({ onClose, onOpenJsonEditor, initialSection = 'appearance' }: SettingsPanelProps): React.ReactElement {
  const { t } = useTranslation()
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection)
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
  // Always the newest draft, also before React renders it.
  const draftRef = useRef(draft)
  const savingRef = useRef<Promise<void> | null>(null)
  const commitTextRef = useRef<(() => void) | null>(null)
  const savedIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Set while the theme preview writes to the store, so the external-change sync ignores it.
  const previewingThemeRef = useRef(false)
  const applySettings = useSettingsStore((s) => s.applySettings)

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

  const changeDraft = (change: (current: UserSettings) => UserSettings) => {
    draftRef.current = change(draftRef.current)
    setDraft(draftRef.current)
  }
  const updateDraft = (patch: Partial<UserSettings>) => changeDraft((current) => ({ ...current, ...patch }))
  const setAgentEnabled = (provider: AgentUsageSource, enabled: boolean) => changeDraft((current) => ({
    ...current,
    agents: { ...current.agents, [provider]: { enabled } },
  }))
  const setAppearance = (appearance: UserSettings['appearance']) => {
    changeDraft((current) => ({ ...current, appearance }))
    previewTheme({ appearance })
  }
  const setThemeId = (themeId: UserSettings['themeId']) => {
    changeDraft((current) => ({ ...current, themeId }))
    previewTheme({ themeId })
  }
  const setGridSize = (gridSize: number) => updateDraft({ gridSize: Math.max(8, Math.min(80, Math.round(gridSize))) })
  const setBrowserHomeUrl = (homeUrl: string) => changeDraft((current) => ({ ...current, browser: { homeUrl } }))
  const setTerminalAttentionEnabled = (attentionEnabled: boolean) => changeDraft((current) => ({
    ...current,
    terminal: { ...current.terminal, attentionEnabled },
  }))
  const setAgentAlertsEnabled = (agentAlertsEnabled: boolean) => changeDraft((current) => ({
    ...current,
    terminal: { ...current.terminal, agentAlertsEnabled },
  }))
  const setTerminalThemeId = (themeId: TerminalThemeId) => {
    changeDraft((current) => ({
      ...current,
      terminal: { ...current.terminal, themeId },
    }))
    previewTheme({ terminalThemeId: themeId })
  }
  const setNotificationAttentionDelayEnabled = (attentionDelayEnabled: boolean) => changeDraft((current) => ({
    ...current,
    notifications: { ...current.notifications, attentionDelayEnabled },
  }))
  const setDesktopAlertsEnabled = (desktopAlertsEnabled: boolean) => changeDraft((current) => ({
    ...current,
    notifications: { ...current.notifications, desktopAlertsEnabled },
  }))
  const setTileCreationAvailable = (type: keyof UserSettings['tiles']['creationAvailability'], available: boolean) => changeDraft((current) => ({
    ...current,
    tiles: {
      creationAvailability: {
        ...DEFAULT_USER_SETTINGS.tiles.creationAvailability,
        ...current.tiles.creationAvailability,
        [type]: available,
      },
    },
  }))
  const updateDraftShortcut = (id: ShortcutId, accelerator: string) => changeDraft((current) => ({
    ...current,
    shortcuts: { ...current.shortcuts, [id]: accelerator },
  }))

  useEffect(() => {
    setActiveSection(initialSection)
    setSaveStatus('idle')
    setSupportLinkFailed(false)
    setLegalDocument(null)
    restoreLegalDocumentFocusRef.current = null
    void window.electron.window.getBackgroundMaterialState()
      .then((state) => setBackgroundMaterialSupported(state.supported))
      .catch(() => setBackgroundMaterialSupported(['none']))
  }, [initialSection])

  // Persists the latest draft and rejects when it cannot. Saves are serialized: while one runs, newer edits
  // are picked up by its loop and callers wait for that same run.
  const flushSave = useCallback((): Promise<void> => {
    if (savingRef.current) return savingRef.current
    const saveUntilCurrent = async (): Promise<void> => {
      while (true) {
        const snapshot = draftRef.current
        const serialized = serializeDraft(snapshot)
        if (serialized === lastPersistedRef.current) return
        try {
          await applySettings(snapshot)
        } catch (error) {
          console.error('[SettingsPanel] Failed to save settings:', error)
          setSaveStatus('error')
          throw error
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
    }
    const run = saveUntilCurrent().finally(() => {
      savingRef.current = null
    })
    savingRef.current = run
    return run
  }, [applySettings])

  // The save status already tells the user about a failure.
  const autosave = useCallback(() => {
    void flushSave().catch(() => undefined)
  }, [flushSave])

  // Also takes the text still being typed, which otherwise waits for the field to lose focus.
  const flushPendingEdits = useCallback((): Promise<void> => {
    commitTextRef.current?.()
    return flushSave()
  }, [flushSave])

  useEffect(() => {
    if (serializeDraft(draft) === lastPersistedRef.current) return
    const timer = setTimeout(autosave, SETTINGS_AUTOSAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [autosave, draft])

  // Leaving Settings by any route unmounts it. A layout cleanup runs while the text field is still registered.
  useLayoutEffect(() => {
    return () => {
      void flushPendingEdits().catch(() => undefined)
    }
  }, [flushPendingEdits])

  // Closing the app waits for the pending edits, and asks what to do when they cannot be saved.
  useEffect(() => windowBufferRegistry.register('settings', flushPendingEdits), [flushPendingEdits])

  useEffect(() => {
    return () => {
      if (savedIndicatorTimerRef.current) clearTimeout(savedIndicatorTimerRef.current)
    }
  }, [])

  // Pick up settings changed elsewhere, as long as nothing local is pending or in flight.
  useEffect(() => {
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
  }, [])

  useEffect(() => {
    void window.electron.agents.detect().then(setAgentDetection).catch(() => setAgentDetection(null))
  }, [])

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

  const handleLegalDocumentBack = useCallback(() => {
    restoreLegalDocumentFocusRef.current = legalDocument
    setLegalDocument(null)
  }, [legalDocument])

  const removeHooks = async (provider: AgentProvider) => {
    try {
      const result = await window.electron.settings.uninstallAgentHooks(provider)
      setAgentHookMessages((messages) => ({ ...messages, [provider]: result.message }))
      setAgentDetection(await window.electron.agents.detect())
    } catch (error) {
      setAgentHookMessages((messages) => ({ ...messages, [provider]: String(error) }))
    }
  }

  const enabledProviders = (['claude', 'codex'] as const).filter((provider) => draft.agents[provider].enabled === true)

  const renderActiveSection = (): React.ReactElement => {
    if (legalDocument) {
      return (
        <React.Suspense fallback={null}>
          <LegalDocuments documentId={legalDocument} onBack={handleLegalDocumentBack} />
        </React.Suspense>
      )
    }

    if (activeSection === 'appearance') {
      return (
        <AppearanceSettings
          draft={draft}
          backgroundMaterialSupported={backgroundMaterialSupported}
          onAppearanceChange={setAppearance}
          onThemeChange={setThemeId}
          onChange={updateDraft}
        />
      )
    }

    if (activeSection === 'density') {
      return <FontsSettings draft={draft} onChange={updateDraft} />
    }

    if (activeSection === 'canvas') {
      return (
        <div className="space-y-6">
          <SettingsGroup>
            <SwitchRow
              title={t('settings.gridVisible')}
              checked={draft.showGrid}
              onChange={(showGrid) => updateDraft({ showGrid })}
            />
            <SwitchRow
              title={t('settings.snapEnabled')}
              checked={draft.snapToGrid}
              onChange={(snapToGrid) => updateDraft({ snapToGrid })}
            />
            <SettingRow
              title={t('settings.gridSize')}
              htmlFor="settings-grid-size"
              control={(
                <input
                  id="settings-grid-size"
                  className={`${settingsFieldClass} w-24 tabular-nums`}
                  type="number"
                  min={8}
                  max={80}
                  step={2}
                  value={draft.gridSize}
                  onChange={(event) => setGridSize(Number(event.target.value))}
                />
              )}
            />
          </SettingsGroup>
        </div>
      )
    }

    if (activeSection === 'bots') {
      return <BotsSettings enabledProviders={enabledProviders} />
    }

    if (activeSection === 'environments') {
      return (
        <EnvironmentsSettings
          value={draft.environments}
          onChange={(environments) => updateDraft({ environments })}
          dbxEnabled={draft.dbx.enabled}
          onDbxEnabledChange={(enabled) => updateDraft({ dbx: { enabled } })}
        />
      )
    }

    if (activeSection === 'work') {
      return (
        <WorkSettings
          value={draft.work}
          enabledProviders={enabledProviders}
          onChange={(patch) => changeDraft((current) => ({ ...current, work: { ...current.work, ...patch } }))}
        />
      )
    }

    if (activeSection === 'agents') {
      return (
        <AgentsSettings
          draft={draft}
          detection={agentDetection}
          hookMessages={agentHookMessages}
          modPanelPromptCopied={modPanelPromptCopied}
          onAgentEnabledChange={setAgentEnabled}
          onAgentAlertsChange={setAgentAlertsEnabled}
          onDesktopAlertsChange={setDesktopAlertsEnabled}
          onWorktreesDirectoryChange={(worktreesDirectory) => updateDraft({ worktreesDirectory })}
          onRemoveHooks={(provider) => void removeHooks(provider)}
          onCopyModPanelPrompt={() => {
            void window.electron.clipboard.writeText(MOD_PANEL_PROMPT).then(() => setModPanelPromptCopied(true))
          }}
        />
      )
    }

    if (activeSection === 'advanced') {
      return (
        <div className="space-y-6">
          <SettingsGroup>
            <SwitchRow
              title={t('settings.updateDiagnostics')}
              description={t('settings.updateDiagnosticsDescription')}
              checked={draft.updateDiagnosticsEnabled}
              onChange={(updateDiagnosticsEnabled) => updateDraft({ updateDiagnosticsEnabled })}
            />
            <SettingRow
              title={t('settings.openRawCanvasJson')}
              control={(
                <button
                  type="button"
                  className={settingsButtonClass}
                  aria-label={`${t('common.edit')}: ${t('settings.openRawCanvasJson')}`}
                  onClick={onOpenJsonEditor}
                >
                  {t('common.edit')}
                </button>
              )}
            />
          </SettingsGroup>
        </div>
      )
    }

    if (activeSection === 'tiles') {
      return (
        <div className="space-y-6">
          <SettingsGroup>
            <SwitchRow
              title={t('settings.delayTimerNativeAttention')}
              description={t('settings.delayTimerNativeAttentionDescription')}
              checked={draft.notifications.attentionDelayEnabled}
              onChange={setNotificationAttentionDelayEnabled}
            />
          </SettingsGroup>

          <SettingsGroup title={t('settings.tileCreation')}>
            {([
              { type: 'agent' as const, label: t('tile.agent') },
              { type: 'note' as const, label: t('tile.note') },
              { type: 'browser' as const, label: t('tile.browser') },
              { type: 'timer' as const, label: t('tile.timer') },
            ]).map(({ type, label }) => (
              <SwitchRow
                key={type}
                title={label}
                checked={draft.tiles.creationAvailability[type]}
                onChange={(available) => setTileCreationAvailable(type, available)}
              />
            ))}
          </SettingsGroup>
        </div>
      )
    }

    if (activeSection === 'browser') {
      return (
        <div className="space-y-6">
          <SettingsGroup>
            <SettingRow
              title={t('settings.homeUrl')}
              description={t('settings.defaultStartPage')}
              htmlFor="settings-home-url"
            >
              <CommittedTextInput
                id="settings-home-url"
                className={`${settingsFieldClass} w-full font-mono`}
                value={draft.browser.homeUrl}
                onCommit={setBrowserHomeUrl}
                commitRef={commitTextRef}
                spellCheck={false}
              />
            </SettingRow>
          </SettingsGroup>
        </div>
      )
    }

    if (activeSection === 'terminal') {
      return (
        <TerminalSettings
          draft={draft}
          onThemeChange={setTerminalThemeId}
          onAttentionChange={setTerminalAttentionEnabled}
        />
      )
    }

    if (activeSection === 'shortcuts') {
      return (
        <ShortcutsSettings
          shortcuts={draft.shortcuts}
          onShortcutChange={updateDraftShortcut}
          onResetAll={() => updateDraft({ shortcuts: { ...DEFAULT_SHORTCUTS } })}
        />
      )
    }

    return (
      <AboutSettings
        privacyButtonRef={privacyDocumentButtonRef}
        termsButtonRef={termsDocumentButtonRef}
        supportLinkFailed={supportLinkFailed}
        onSupportLinkClick={handleSupportLinkClick}
        onOpenLegalDocument={setLegalDocument}
      />
    )
  }

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 outline-hidden"
      role="region"
      aria-label={t('settings.pageTitle')}
      tabIndex={-1}
      autoFocus
      data-settings-view="true"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <SettingsNav
        sections={SETTINGS_SECTIONS.map(({ id, icon }) => ({ id, icon, label: getSectionLabel(t, id) }))}
        active={activeSection}
        onSelect={(id) => {
          if (id === activeSection) {
            setLegalDocument(null)
            return
          }
          leaveUnsavedChanges(() => {
            setLegalDocument(null)
            setActiveSection(id)
          })
        }}
        onBack={onClose}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-primary">
        <header className="flex shrink-0 items-baseline justify-between gap-4 border-b border-border px-6 py-3.5">
          <h1 className="text-xl font-semibold text-text-display">{getSectionLabel(t, activeSection)}</h1>
          <div className="text-xs" role="status">
            {saveStatus === 'saved' && <span className="text-text-secondary">{t('settings.saved')}</span>}
            {saveStatus === 'error' && <span className="text-danger">{t('settings.saveFailed')}</span>}
          </div>
        </header>
        <div key={legalDocument ?? activeSection} className="min-h-0 flex-1 overflow-y-auto">
          <div className={`w-full px-6 py-5 ${activeSection === 'bots' ? 'max-w-[1280px]' : 'max-w-[880px]'}`}>
            {renderActiveSection()}
          </div>
        </div>
      </div>
    </div>
  )
}
