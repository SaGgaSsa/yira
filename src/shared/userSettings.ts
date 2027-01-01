import { normalizeAppThemeId } from './appThemes'
import { normalizeEnvironments } from './environments'
import type { ConfigurableTileCreationType, UserSettings } from './types'
import { DEFAULT_USER_SETTINGS } from './types'
import { normalizeTerminalThemeId } from './terminalThemes'
import { normalizeWorkStageBots } from './workBots'

export const MIN_FONT_SIZE_PX = 10
export const MAX_FONT_SIZE_PX = 36
export const MAX_FONT_FAMILY_LENGTH = 100
const MAX_WORKTREES_DIRECTORY_LENGTH = 1_024

/** Bundled stacks, used when no family is chosen and as the fallback behind a chosen one. */
export const DEFAULT_INTERFACE_FONT_STACK = "'Saira', 'Segoe UI', sans-serif"
export const DEFAULT_MONO_FONT_STACK = "'IBM Plex Mono', 'JetBrains Mono', 'Consolas', monospace"

export type LegacyFontSize = 'small' | 'medium' | 'large'

type RawUserSettings = Omit<Partial<UserSettings>, 'terminal' | 'agents' | 'notifications' | 'updateDiagnosticsEnabled' | 'updateDiagnosticsMigrationComplete'> & {
  groups?: unknown
  fontSize?: unknown
  terminal?: Partial<UserSettings['terminal']>
  notifications?: Partial<UserSettings['notifications']>
  agents?: Partial<Record<'claude' | 'codex' | 'opencode', { enabled?: unknown }>>
  updateDiagnosticsEnabled?: unknown
  updateDiagnosticsMigrationComplete?: unknown
}

const LEGACY_FONT_SIZE_PX: Record<LegacyFontSize, number> = {
  small: 14,
  medium: 16,
  large: 18,
}

function isLegacyFontSize(value: unknown): value is LegacyFontSize {
  return value === 'small' || value === 'medium' || value === 'large'
}

function normalizeLanguage(value: unknown): UserSettings['language'] {
  return value === 'es' ? 'es' : 'en'
}

export function clampFontSizePx(value: unknown, fallback = DEFAULT_USER_SETTINGS.interfaceFontSizePx): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.max(MIN_FONT_SIZE_PX, Math.min(MAX_FONT_SIZE_PX, Math.round(numeric)))
}

/** Keeps a single family name that is safe to quote inside a CSS font stack. */
export function normalizeFontFamily(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/["'`;{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_FONT_FAMILY_LENGTH).trim()
}

export function buildFontStack(family: string, fallbackStack: string): string {
  const normalized = normalizeFontFamily(family)
  return normalized ? `'${normalized}', ${fallbackStack}` : fallbackStack
}

/** Keeps an absolute folder path; anything else falls back to the default folder. */
export function normalizeWorktreesDirectory(value: unknown): string {
  if (typeof value !== 'string') return ''
  const path = value.trim()
  const isAbsolute = /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(path)
  return isAbsolute && path.length <= MAX_WORKTREES_DIRECTORY_LENGTH && !/[\u0000-\u001f]/.test(path) ? path : ''
}

export function normalizeUserSettings(raw: RawUserSettings = {}): UserSettings {
  const legacyFontSize = isLegacyFontSize(raw.fontSize) ? LEGACY_FONT_SIZE_PX[raw.fontSize] : undefined
  const fontFallback = legacyFontSize ?? DEFAULT_USER_SETTINGS.interfaceFontSizePx
  const {
    fontSize: _legacyFontSize,
    groups: _legacyGroups,
    updateDiagnosticsEnabled,
    updateDiagnosticsMigrationComplete,
    ...settings
  } = raw
  const diagnosticsMigrationComplete = updateDiagnosticsMigrationComplete === true
  const rawCreationAvailability = raw.tiles?.creationAvailability as Record<string, unknown> | undefined
  const getCreationAvailability = (type: ConfigurableTileCreationType) => {
    const value = rawCreationAvailability?.[type]
    return typeof value === 'boolean' ? value : DEFAULT_USER_SETTINGS.tiles.creationAvailability[type]
  }

  const { work } = raw

  return {
    ...DEFAULT_USER_SETTINGS,
    ...settings,
    work: {
      enabled: work?.enabled === true,
      defaultFlow: work?.defaultFlow === 'short' ? 'short' : 'full',
      defaultProvider: work?.defaultProvider === 'claude' || work?.defaultProvider === 'codex' ? work.defaultProvider : null,
      bots: normalizeWorkStageBots(work?.bots) ?? {},
      worktree: work?.worktree === true,
    },
    dbx: { enabled: raw.dbx?.enabled === true },
    environments: normalizeEnvironments(raw.environments),
    agents: {
      claude: { enabled: raw.agents?.claude?.enabled !== false },
      codex: { enabled: raw.agents?.codex?.enabled !== false },
      opencode: { enabled: raw.agents?.opencode?.enabled === true },
    },
    worktreesDirectory: normalizeWorktreesDirectory(raw.worktreesDirectory),
    language: normalizeLanguage(raw.language),
    themeId: normalizeAppThemeId(raw.themeId),
    windowBackgroundMaterial: raw.windowBackgroundMaterial === 'mica' || raw.windowBackgroundMaterial === 'acrylic' || raw.windowBackgroundMaterial === 'translucent'
      ? raw.windowBackgroundMaterial
      : 'none',
    interfaceFontSizePx: clampFontSizePx(raw.interfaceFontSizePx, fontFallback),
    tileFontSizePx: clampFontSizePx(raw.tileFontSizePx, fontFallback),
    interfaceFontFamily: normalizeFontFamily(raw.interfaceFontFamily),
    monoFontFamily: normalizeFontFamily(raw.monoFontFamily),
    updateDiagnosticsEnabled: diagnosticsMigrationComplete ? updateDiagnosticsEnabled === true : true,
    updateDiagnosticsMigrationComplete: true,
    browser: {
      ...DEFAULT_USER_SETTINGS.browser,
      ...(raw.browser ?? {}),
    },
    terminal: {
      ...DEFAULT_USER_SETTINGS.terminal,
      ...(raw.terminal ?? {}),
      readingMode: typeof raw.terminal?.readingMode === 'boolean'
        ? raw.terminal.readingMode
        : DEFAULT_USER_SETTINGS.terminal.readingMode,
      themeId: normalizeTerminalThemeId(raw.terminal?.themeId),
    },
    notifications: {
      ...DEFAULT_USER_SETTINGS.notifications,
      ...(raw.notifications ?? {}),
      desktopAlertsEnabled: typeof raw.notifications?.desktopAlertsEnabled === 'boolean'
        ? raw.notifications.desktopAlertsEnabled
        : DEFAULT_USER_SETTINGS.notifications.desktopAlertsEnabled,
    },
    tiles: {
      ...DEFAULT_USER_SETTINGS.tiles,
      ...(raw.tiles ?? {}),
      creationAvailability: {
        agent: getCreationAvailability('agent'),
        note: getCreationAvailability('note'),
        browser: getCreationAvailability('browser'),
        timer: getCreationAvailability('timer'),
      },
    },
  }
}
