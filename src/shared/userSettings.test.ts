import { DEFAULT_MONO_FONT_STACK, MAX_FONT_FAMILY_LENGTH, buildFontStack, normalizeUserSettings } from './userSettings'
import { DEFAULT_TERMINAL_THEME_ID, TERMINAL_THEME_IDS, getTerminalTheme } from './terminalThemes'
import { DEFAULT_USER_SETTINGS } from './types'
import type { UserSettings } from './types'

const defaults = normalizeUserSettings({})
if (defaults.browser.homeUrl !== 'about:blank') throw new Error('default browser home URL must be about:blank')
if (defaults.language !== 'en') throw new Error('language must default to English')
if (defaults.terminal.attentionEnabled !== true) throw new Error('terminal attention must default on')
if (defaults.terminal.agentAlertsEnabled !== true) throw new Error('agent alerts must default on')
if (defaults.terminal.themeId !== DEFAULT_TERMINAL_THEME_ID) throw new Error('terminal theme must default to Yira default')
if (defaults.windowBackgroundMaterial !== 'none') throw new Error('window background material must default to none')
for (const material of ['mica', 'acrylic', 'translucent'] as const) {
  if (normalizeUserSettings({ windowBackgroundMaterial: material }).windowBackgroundMaterial !== material) {
    throw new Error(`${material} window background material must be preserved`)
  }
}
if (normalizeUserSettings({ windowBackgroundMaterial: 'invalid' as never }).windowBackgroundMaterial !== 'none') {
  throw new Error('invalid window background material must normalize to none')
}
if (defaults.notifications.attentionDelayEnabled !== true) throw new Error('native attention delay must default on')
if (defaults.notifications.desktopAlertsEnabled !== true) throw new Error('desktop agent alerts must default on')
if (!defaults.agents.claude.enabled || !defaults.agents.codex.enabled) throw new Error('agent settings must default enabled before main-process detection')
const agentPreferences = normalizeUserSettings({ agents: { claude: { enabled: false }, codex: { enabled: true } } })
if (agentPreferences.agents.claude.enabled || !agentPreferences.agents.codex.enabled) throw new Error('saved agent preferences must be preserved')
if (defaults.worktreesDirectory !== '') throw new Error('the worktree folder must default to the Yira home')
if (normalizeUserSettings({ worktreesDirectory: ' D:\\worktrees ' }).worktreesDirectory !== 'D:\\worktrees') throw new Error('an absolute worktree folder must be kept')
if (normalizeUserSettings({ worktreesDirectory: 'relative/worktrees' }).worktreesDirectory !== '') throw new Error('a relative worktree folder must fall back to the default')

const diagnosticsDefault = normalizeUserSettings({} as unknown as Partial<UserSettings>)
if (diagnosticsDefault.updateDiagnosticsEnabled !== true) {
  throw new Error('update diagnostics must default enabled during testing')
}
if (diagnosticsDefault.updateDiagnosticsMigrationComplete !== true) {
  throw new Error('new settings must mark update diagnostics migration complete')
}

const migratedDiagnostics = normalizeUserSettings({ updateDiagnosticsEnabled: false } as unknown as Partial<UserSettings>)
if (migratedDiagnostics.updateDiagnosticsEnabled !== true) {
  throw new Error('existing settings must enable update diagnostics once')
}

const optedOutDiagnostics = normalizeUserSettings({
  updateDiagnosticsEnabled: false,
  updateDiagnosticsMigrationComplete: true,
} as unknown as Partial<UserSettings>)
if (optedOutDiagnostics.updateDiagnosticsEnabled !== false) {
  throw new Error('explicit update diagnostics opt-out must be preserved after migration')
}

const small = normalizeUserSettings({ fontSize: 'small' })
if (small.interfaceFontSizePx !== 14) throw new Error('small legacy font must migrate to 14px interface font')
if (small.tileFontSizePx !== 14) throw new Error('small legacy font must migrate to 14px tile font')
if ('fontSize' in small) throw new Error('legacy font field must not be persisted after normalization')

const medium = normalizeUserSettings({ fontSize: 'medium' })
if (medium.interfaceFontSizePx !== 16) throw new Error('medium legacy font must migrate to 16px interface font')
if (medium.tileFontSizePx !== 16) throw new Error('medium legacy font must migrate to 16px tile font')

const large = normalizeUserSettings({ fontSize: 'large' })
if (large.interfaceFontSizePx !== 18) throw new Error('large legacy font must migrate to 18px interface font')
if (large.tileFontSizePx !== 18) throw new Error('large legacy font must migrate to 18px tile font')

const explicit = normalizeUserSettings({ interfaceFontSizePx: 10, tileFontSizePx: 36, fontSize: 'large' })
if (explicit.interfaceFontSizePx !== 10) throw new Error('explicit interface font must win over legacy font')
if (explicit.tileFontSizePx !== 36) throw new Error('explicit tile font must win over legacy font')

const clamped = normalizeUserSettings({ interfaceFontSizePx: 3, tileFontSizePx: 99 })
if (clamped.interfaceFontSizePx !== 10) throw new Error('interface font must clamp to minimum')
if (clamped.tileFontSizePx !== 36) throw new Error('tile font must clamp to maximum')

const legacy = normalizeUserSettings({ groups: { enabled: true } })
if ('groups' in legacy) throw new Error('legacy tile group settings must be discarded')
if (legacy.terminal.attentionEnabled !== true) throw new Error('legacy settings must migrate terminal attention on')
if (legacy.notifications.attentionDelayEnabled !== true) throw new Error('legacy settings must migrate native attention delay on')
if (legacy.notifications.desktopAlertsEnabled !== true) throw new Error('legacy settings must migrate desktop agent alerts on')

const disabled = normalizeUserSettings({ terminal: { attentionEnabled: false } })
if (disabled.terminal.attentionEnabled !== false) throw new Error('disabled terminal attention setting must be preserved')

if (defaults.terminal.readingMode !== false) throw new Error('reading mode must default off')

const readingMode = normalizeUserSettings({ terminal: { readingMode: true } })
if (readingMode.terminal.readingMode !== true) throw new Error('enabled reading mode setting must be preserved')

const invalidReadingMode = normalizeUserSettings({ terminal: { readingMode: 'yes' as never } })
if (invalidReadingMode.terminal.readingMode !== false) throw new Error('invalid reading mode must normalize to default')

const disabledAgentAlerts = normalizeUserSettings({ terminal: { agentAlertsEnabled: false } })
if (disabledAgentAlerts.terminal.agentAlertsEnabled !== false) {
  throw new Error('disabled agent alerts setting must be preserved')
}

const validTerminalTheme = normalizeUserSettings({ terminal: { attentionEnabled: true, themeId: 'high-contrast' } })
if (validTerminalTheme.terminal.themeId !== 'high-contrast') throw new Error('valid terminal theme setting must be preserved')

const invalidTerminalTheme = normalizeUserSettings({ terminal: { attentionEnabled: true, themeId: 'unknown' as never } })
if (invalidTerminalTheme.terminal.themeId !== DEFAULT_TERMINAL_THEME_ID) throw new Error('invalid terminal theme must normalize to default')

for (const themeId of ['yira-default', 'classic-dark', 'light', 'high-contrast'] as const) {
  if (!TERMINAL_THEME_IDS.includes(themeId)) throw new Error(`terminal theme registry must include ${themeId}`)
  const theme = getTerminalTheme(themeId)
  if (!theme.colors.background || !theme.colors.foreground) throw new Error(`${themeId} must define terminal base colors`)
}

const immediateAttention = normalizeUserSettings({ notifications: { attentionDelayEnabled: false } })
if (immediateAttention.notifications.attentionDelayEnabled !== false) throw new Error('disabled native attention delay must be preserved')

const disabledDesktopAlerts = normalizeUserSettings({ notifications: { desktopAlertsEnabled: false } })
if (disabledDesktopAlerts.notifications.desktopAlertsEnabled !== false) {
  throw new Error('disabled desktop agent alerts must be preserved')
}

const invalidDesktopAlerts = normalizeUserSettings({ notifications: { desktopAlertsEnabled: 'false' as never } })
if (invalidDesktopAlerts.notifications.desktopAlertsEnabled !== true) {
  throw new Error('invalid desktop agent alerts must default on')
}

if (defaults.work.enabled !== false) throw new Error('Work must default off')

const work = normalizeUserSettings({ work: { enabled: true, defaultFlow: 'short', defaultProvider: 'codex', bots: { test: { botId: 'bot-a' } }, worktree: true } })
if (JSON.stringify(work.work) !== JSON.stringify({ enabled: true, defaultFlow: 'short', defaultProvider: 'codex', bots: { test: { botId: 'bot-a' } }, worktree: true })) {
  throw new Error('Work settings must be preserved')
}

const invalidWork = normalizeUserSettings({ work: { enabled: 'yes', defaultFlow: 'other', defaultProvider: 'opencode', bots: { test: { botId: 'x' } }, worktree: 1 } as never })
if (JSON.stringify(invalidWork.work) !== JSON.stringify(DEFAULT_USER_SETTINGS.work)) {
  throw new Error('invalid Work settings must normalize to defaults')
}

const legacyTileAvailability = normalizeUserSettings({
  tiles: {
    creationAvailability: { note: true, browser: false, timer: false } as UserSettings['tiles']['creationAvailability'],
  },
})
if (legacyTileAvailability.tiles.creationAvailability.agent !== true) {
  throw new Error('agent tile creation must default on for existing settings')
}

const disabledAgentTile = normalizeUserSettings({
  tiles: {
    creationAvailability: { ...DEFAULT_USER_SETTINGS.tiles.creationAvailability, agent: false },
  },
})
if (disabledAgentTile.tiles.creationAvailability.agent !== false) {
  throw new Error('disabled agent tile creation setting must be preserved')
}

const invalidAgentTileAvailability = normalizeUserSettings({
  tiles: {
    creationAvailability: {
      ...DEFAULT_USER_SETTINGS.tiles.creationAvailability,
      agent: 'false',
    } as unknown as UserSettings['tiles']['creationAvailability'],
  },
})
if (invalidAgentTileAvailability.tiles.creationAvailability.agent !== true) {
  throw new Error('invalid agent tile creation setting must normalize to the default')
}

const withoutLegacyFiles = normalizeUserSettings({
  tiles: {
    creationAvailability: { files: true } as unknown as UserSettings['tiles']['creationAvailability'],
  },
})
if ('files' in withoutLegacyFiles.tiles.creationAvailability) {
  throw new Error('legacy files tile creation settings must be removed during normalization')
}

const spanishLanguage = normalizeUserSettings({ language: 'es' })
if (spanishLanguage.language !== 'es') throw new Error('Spanish language setting must be preserved')

const invalidLanguage = normalizeUserSettings({ language: 'fr' as never })
if (invalidLanguage.language !== 'en') throw new Error('invalid language setting must normalize to English')

const defaultFonts = normalizeUserSettings({})
if (defaultFonts.interfaceFontFamily !== '' || defaultFonts.monoFontFamily !== '') {
  throw new Error('font families must default to the bundled fonts')
}

const customFonts = normalizeUserSettings({
  interfaceFontFamily: '  Segoe   UI ',
  monoFontFamily: '"JetBrainsMono Nerd Font";} body{color:red',
})
if (customFonts.interfaceFontFamily !== 'Segoe UI') throw new Error('font family whitespace must be collapsed')
if (customFonts.monoFontFamily !== 'JetBrainsMono Nerd Font bodycolor:red') {
  throw new Error('font family must drop quotes and CSS delimiters')
}

const invalidFonts = normalizeUserSettings({ interfaceFontFamily: 12 as never, monoFontFamily: 'x'.repeat(200) })
if (invalidFonts.interfaceFontFamily !== '') throw new Error('non-string font family must normalize to empty')
if (invalidFonts.monoFontFamily.length !== MAX_FONT_FAMILY_LENGTH) throw new Error('font family must be truncated')

if (buildFontStack('', DEFAULT_MONO_FONT_STACK) !== DEFAULT_MONO_FONT_STACK) {
  throw new Error('empty font family must use the bundled stack')
}
if (buildFontStack('Cascadia Code', DEFAULT_MONO_FONT_STACK) !== `'Cascadia Code', ${DEFAULT_MONO_FONT_STACK}`) {
  throw new Error('chosen font family must lead the bundled stack')
}
