import { app, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { existsSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { is } from '@electron-toolkit/utils'
import { YIRA_HOME } from '../paths'
import type { AgentProvider, AgentUsageSource, ClaudeStatusLineMutationResult, ClaudeStatusLineState, UserSettings } from '@shared/types'
import type { Environment } from '@shared/environments'
import { CONFIGURABLE_SHORTCUT_IDS, normalizeShortcutSettings } from '@shared/shortcuts'
import { normalizeUserSettings } from '@shared/userSettings'
import { writeFileAtomic, writeFileAtomicFollowingLinks } from '@shared/atomicWrite'
import { resolveSupportedLanguage } from '@shared/language'
import { uninstallClaudeHookConfiguration, uninstallCodexHookConfiguration, type AgentHookProvider } from '../agentHookConfiguration'
import { getClaudeStatusLineState, installClaudeStatusLine, uninstallClaudeStatusLine } from '../claudeStatusLineConfiguration'
import { setMainLanguage } from '../i18n'
import { getAgentHomeDirectory } from '../agents/providers'
import { getOpenCodeDataDirectory } from '../opencodeUsage'

const SETTINGS_PATH = join(YIRA_HOME, 'settings.json')
let currentSettings: UserSettings | null = null
let pendingSettingsWrite: Promise<void> = Promise.resolve()

// Queued so that overlapping saves reach disk in call order.
function writeSettingsFile(settings: UserSettings): Promise<void> {
  const data = JSON.stringify(settings, null, 2)
  const write = pendingSettingsWrite.then(async () => {
    await fs.mkdir(YIRA_HOME, { recursive: true })
    await writeFileAtomic(SETTINGS_PATH, data)
  })
  pendingSettingsWrite = write.catch(() => undefined)
  return write
}

function normalizeSettings(raw: unknown): UserSettings {
  const rawSettings = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Partial<UserSettings>
    : {}
  const normalized = normalizeUserSettings(rawSettings)
  return {
    ...normalized,
    shortcuts: normalizeShortcutSettings(rawSettings.shortcuts),
  }
}

// Usage services only read `agents`; other settings re-render the UI but do not
// change which providers they collect.
function agentUsageSettingsChanged(previous: UserSettings | null, next: UserSettings): boolean {
  if (!previous) return true
  return (['claude', 'codex'] as const).some(
    (provider) => previous.agents[provider].enabled !== next.agents[provider].enabled,
  )
}

export function getEnabledAgentProviders(): AgentProvider[] {
  const settings = currentSettings
  return (['claude', 'codex'] as const).filter((provider) => settings?.agents[provider].enabled === true)
}

/** Usage sources follow the enabled agents, plus OpenCode when the user enabled it. */
export function getEnabledAgentUsageSources(): AgentUsageSource[] {
  const sources: AgentUsageSource[] = getEnabledAgentProviders()
  if (currentSettings?.agents.opencode?.enabled === true) sources.push('opencode')
  return sources
}

/** Folder chosen for new agent worktrees, or an empty string to use the workspace default. */
export function getWorktreesDirectory(): string {
  return currentSettings?.worktreesDirectory ?? ''
}

export function getEnvironments(): Environment[] {
  return currentSettings?.environments ?? []
}

export function isDbxEnabled(): boolean {
  return currentSettings?.dbx.enabled === true
}

function getAgentHookPath(provider: AgentHookProvider): string {
  return join(getAgentHomeDirectory(provider), provider === 'codex' ? 'hooks.json' : 'settings.json')
}

function getAgentHookClientCommand(): string {
  return is.dev ? `node ${JSON.stringify(join(process.cwd(), 'resources', 'agent-hook-client.mjs'))}` : `node ${JSON.stringify(join(process.resourcesPath, 'agent-hook-client.mjs'))}`
}

function getClaudeSettingsPath(): string {
  return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json')
}

function getClaudeStatusLineClientCommand(): string {
  const scriptPath = is.dev ? join(process.cwd(), 'resources', 'claude-statusline-capture.mjs') : join(process.resourcesPath, 'claude-statusline-capture.mjs')
  return `node ${JSON.stringify(scriptPath)}`
}

async function readClaudeSettings(path: string): Promise<{ text: string; exists: boolean }> {
  try { return { text: await fs.readFile(path, 'utf8'), exists: true } } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { text: '{}', exists: false }
    throw error
  }
}

async function getClaudeStatusLine(): Promise<ClaudeStatusLineState> {
  try {
    const { text } = await readClaudeSettings(getClaudeSettingsPath())
    return getClaudeStatusLineState(text, getClaudeStatusLineClientCommand())
  } catch {
    return { status: 'unsupported', message: 'Claude Code settings could not be read.' }
  }
}

async function mutateClaudeStatusLine(operation: 'install' | 'uninstall'): Promise<ClaudeStatusLineMutationResult> {
  const path = getClaudeSettingsPath()
  try {
    const original = await readClaudeSettings(path)
    const clientCommand = getClaudeStatusLineClientCommand()
    const result = operation === 'install'
      ? installClaudeStatusLine(original.text, clientCommand)
      : uninstallClaudeStatusLine(original.text, clientCommand)
    if (!result.ok || !result.changed) return result

    await fs.mkdir(join(path, '..'), { recursive: true })
    const current = await readClaudeSettings(path)
    if (current.exists !== original.exists || current.text !== original.text) {
      return {
        ok: false,
        success: false,
        status: 'conflict',
        changed: false,
        text: original.text,
        message: 'Claude Code settings changed while Yira was preparing the update. Review the file and try again.',
      }
    }
    await writeFileAtomicFollowingLinks(path, result.text)
    return result
  } catch {
    return {
      ok: false,
      success: false,
      status: 'unsupported',
      changed: false,
      text: '{}',
      message: 'Claude Code settings could not be updated.',
    }
  }
}

async function removeAgentHooks(provider: AgentHookProvider) {
  const path = getAgentHookPath(provider)
  let text = '{}'
  try { text = await fs.readFile(path, 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const command = getAgentHookClientCommand()
  const result = provider === 'codex'
    ? uninstallCodexHookConfiguration(text, command)
    : uninstallClaudeHookConfiguration(text, command)
  if (result.ok && result.changed) {
    await fs.mkdir(join(path, '..'), { recursive: true })
    await writeFileAtomicFollowingLinks(path, result.text)
  }
  return result
}

export async function loadStoredUserSettings(): Promise<UserSettings | null> {
  try {
    const raw = await fs.readFile(SETTINGS_PATH, 'utf8')
    const parsed = JSON.parse(raw)
    const hasLanguage = Object.prototype.hasOwnProperty.call(parsed, 'language')
    const normalized = normalizeSettings({
      ...parsed,
      agents: {
        ...(!Object.prototype.hasOwnProperty.call(parsed, 'agents') ? {
          claude: { enabled: existsSync(getAgentHomeDirectory('claude')) },
          codex: { enabled: existsSync(getAgentHomeDirectory('codex')) },
        } : parsed.agents),
        ...(!parsed.agents?.opencode
          ? { opencode: { enabled: existsSync(getOpenCodeDataDirectory()) } }
          : {}),
      },
      language: hasLanguage ? parsed.language : resolveSupportedLanguage(app.getLocale()),
    })
    setMainLanguage(normalized.language)
    currentSettings = normalized

    if (
      Object.prototype.hasOwnProperty.call(parsed, 'fontSize') ||
      !Object.prototype.hasOwnProperty.call(parsed, 'interfaceFontSizePx') ||
      !Object.prototype.hasOwnProperty.call(parsed, 'tileFontSizePx') ||
      !Object.prototype.hasOwnProperty.call(parsed, 'updateDiagnosticsEnabled') ||
      typeof parsed.updateDiagnosticsEnabled !== 'boolean' ||
      !Object.prototype.hasOwnProperty.call(parsed, 'updateDiagnosticsMigrationComplete') ||
      typeof parsed.updateDiagnosticsMigrationComplete !== 'boolean' ||
      parsed.updateDiagnosticsMigrationComplete !== normalized.updateDiagnosticsMigrationComplete ||
      !hasLanguage ||
      parsed.language !== normalized.language ||
      parsed.themeId !== normalized.themeId ||
      typeof parsed?.terminal?.agentAlertsEnabled !== 'boolean' ||
      parsed?.terminal?.themeId !== normalized.terminal.themeId ||
      parsed.windowBackgroundMaterial !== normalized.windowBackgroundMaterial
      || !Object.prototype.hasOwnProperty.call(parsed, 'agents')
      || !parsed.agents?.opencode
      || typeof parsed?.notifications?.desktopAlertsEnabled !== 'boolean'
      || parsed.notifications.desktopAlertsEnabled !== normalized.notifications.desktopAlertsEnabled
      || CONFIGURABLE_SHORTCUT_IDS.some((id) => parsed?.shortcuts?.[id] !== normalized.shortcuts[id])
    ) {
      await writeSettingsFile(normalized)
    }

    return normalized
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const defaults = normalizeSettings({ language: resolveSupportedLanguage(app.getLocale()) })
      defaults.agents.claude.enabled = existsSync(getAgentHomeDirectory('claude'))
      defaults.agents.codex.enabled = existsSync(getAgentHomeDirectory('codex'))
      defaults.agents.opencode = { enabled: existsSync(getOpenCodeDataDirectory()) }
      currentSettings = defaults
      setMainLanguage(defaults.language)
      await writeSettingsFile(defaults)
      return defaults
    }
    return null
  }
}

export function registerSettingsIPC(options: { onSave?: () => void } = {}): void {
  ipcMain.handle('settings:load', async (): Promise<UserSettings | null> => {
    const settings = await loadStoredUserSettings()
    return settings
  })

  ipcMain.handle('settings:save', async (_, settings: UserSettings): Promise<void> => {
    const previous = currentSettings
    const normalized = normalizeSettings(settings)
    setMainLanguage(normalized.language)
    currentSettings = normalized

    await writeSettingsFile(normalized)
    if (agentUsageSettingsChanged(previous, normalized)) options.onSave?.()
  })

  ipcMain.handle('agentHooks:uninstall', async (_, provider: AgentHookProvider) => removeAgentHooks(provider))
  ipcMain.handle('claudeStatusLine:status', async (): Promise<ClaudeStatusLineState> => getClaudeStatusLine())
  ipcMain.handle('claudeStatusLine:install', async (): Promise<ClaudeStatusLineMutationResult> => mutateClaudeStatusLine('install'))
  ipcMain.handle('claudeStatusLine:uninstall', async (): Promise<ClaudeStatusLineMutationResult> => mutateClaudeStatusLine('uninstall'))
}
