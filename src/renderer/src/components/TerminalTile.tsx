import { resolveTerminalThemeId } from '@/utils/terminalTheme'
import { useLightAppearance } from '@/hooks/useLightAppearance'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { FileTileOpenOptions, RemotePreparationResult, RemotePreparationStatus, TerminalCreateOptions, TerminalExitEvent, TileState, WorkspaceConfig } from '@shared/types'
import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import { DEFAULT_MONO_FONT_STACK, buildFontStack } from '@shared/userSettings'
import { useCanvasStore } from '@/store/canvasStore'
import { useSettingsStore } from '@/store/settingsStore'
import { isAgentListFocused, isAgentRowFocusedForTile } from '@/utils/agentListFocus'
import { isTerminalInputAttended } from '@/utils/terminalAttention'
import { buildTerminalStartupCommand } from '@/utils/terminalLaunch'
import { getTerminalContainerBackground } from '@/utils/terminalTheme'
import { buildTerminalContextMenuItems } from '@/utils/terminalContextMenu'
import { readTerminalPasteData } from '@/utils/terminalClipboard'
import type { TerminalLinkTarget } from '@/utils/terminalContextMenu'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { useAgentTextSendContext } from './AgentTextSendContext'
import {
  useTerminalRuntimeApi,
  type TerminalRuntimeCreateRequest,
} from './TerminalRuntimeProvider'
import { READING_MODE_COLUMNS, type ReadingColumnInset, type TerminalRuntime, type TerminalRuntimeSnapshot, type TerminalRuntimeViewOptions } from '@/utils/terminalRuntime'
import type { TerminalRuntimeRegistry } from '@/utils/terminalRuntimeRegistry'
import { destroyTerminalRuntime } from '@/utils/terminalRuntimeCleanup'
import { TerminalSearchBar } from './TerminalSearchBar'

interface Props {
  tile: TileState
  workspaceId: string
  workspaceConfig: WorkspaceConfig
  isFocused: boolean
  edgeToEdge?: boolean
  /** Limits the terminal to the reading column width and centers it. */
  readingColumn?: boolean
  /** Overlay content aligned with the terminal column, positioned over the tile. */
  children?: React.ReactNode
  /** Connect an existing daemon-backed script session without creating a shell. */
  connectOnly?: boolean
  /** Copy the selection to the clipboard as soon as a mouse selection ends. */
  copyOnSelect?: boolean
  isVisible?: boolean
  autoFocus?: boolean
  onFocus: () => void
  onUpdate: (patch: Partial<TileState>) => void
  /** Asks the user to close the tile, as the tile's close button does; resolves whether it closed. */
  onDelete?: () => void | Promise<boolean>
  onOpenBrowserTile?: (url: string) => void
  onOpenFileTile?: (relativePath: string, options?: FileTileOpenOptions) => void | Promise<void>
}

interface RemoteTerminalReconnectNoticeProps {
  visible: boolean
  reconnecting: boolean
  onReconnect: () => void
  message?: string
  reconnectLabel?: string
  reconnectingLabel?: string
}

export function RemoteTerminalReconnectNotice({
  visible,
  reconnecting,
  onReconnect,
  message = 'SSH connection closed',
  reconnectLabel = 'Reconnect',
  reconnectingLabel = 'Reconnecting…',
}: RemoteTerminalReconnectNoticeProps): React.ReactElement | null {
  if (!visible) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-md border border-border-visible bg-bg-tertiary/95 px-3 py-2 text-xs text-text-secondary shadow-lg"
    >
      <span>{message}</span>
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-sm border border-border-visible px-2 py-1 text-text-display transition-colors hover:bg-hover-bg disabled:cursor-wait disabled:opacity-60"
        disabled={reconnecting}
        onClick={onReconnect}
      >
        <RefreshCw size={12} className={reconnecting ? 'animate-spin' : undefined} />
        <span>{reconnecting ? reconnectingLabel : reconnectLabel}</span>
      </button>
    </div>
  )
}

export async function restartTerminalAfterExit(
  destroy: () => Promise<void>,
  restart: () => void,
): Promise<void> {
  await destroy()
  restart()
}

export function getRemoteTerminalExitEvent(
  connection: TileState['terminalConnection'],
  exitEvent: TerminalExitEvent | undefined,
): TerminalExitEvent | null {
  return connection === 'remote-ssh' && exitEvent ? exitEvent : null
}

/** Exit codes from a user-requested agent exit: normal exit, SIGINT, and Windows Ctrl+C. */
const AGENT_USER_EXIT_CODES = new Set([0, 130, 0xC000013A])

/**
 * Agent tiles close themselves when the user leaves the agent. Failed launches
 * keep the tile open so the error output stays visible.
 */
export function shouldCloseExitedAgentTile(
  tile: Pick<TileState, 'agent' | 'terminalConnection'>,
  exitEvent: TerminalExitEvent | null,
): boolean {
  if (!tile.agent || tile.terminalConnection === 'remote-ssh' || !exitEvent) return false
  return AGENT_USER_EXIT_CODES.has(exitEvent.exitCode)
}

export interface RemoteTerminalPreparationOptions {
  isCancelled: () => boolean
  prepare: () => Promise<RemotePreparationResult>
  create: () => Promise<void>
}

export async function prepareRemoteTerminal({
  isCancelled,
  prepare,
  create,
}: RemoteTerminalPreparationOptions): Promise<void> {
  await prepare()
  if (isCancelled()) return
  await create()
}

export type RemotePreparationProgressSubscription = (
  workspaceId: string,
  callback: (status: RemotePreparationStatus) => void,
) => () => void

/**
 * Keep the progress callback inert after cancellation. The preload cleanup is
 * still called exactly once, even if React runs more than one teardown path.
 */
export function subscribeToRemotePreparationProgress(
  subscribe: RemotePreparationProgressSubscription,
  workspaceId: string,
  onProgress: (status: RemotePreparationStatus) => void,
): () => void {
  let active = true
  let unsubscribe: (() => void) | null = null

  unsubscribe = subscribe(workspaceId, (status) => {
    if (!active) return
    onProgress(status)
  })

  return () => {
    if (!active) return
    active = false
    const cleanup = unsubscribe
    unsubscribe = null
    cleanup?.()
  }
}

export type RemotePreparationMessageKey =
  | 'terminal.wakeOnLanPreparing'
  | 'terminal.wakeOnLanPacketSent'
  | 'terminal.wakeOnLanHostOnline'
  | 'terminal.wakeOnLanSshReady'
  | 'terminal.wakeOnLanUnconfirmed'

export function getRemotePreparationMessageKey(
  status: RemotePreparationStatus,
): RemotePreparationMessageKey {
  switch (status) {
    case 'packet-sent':
      return 'terminal.wakeOnLanPacketSent'
    case 'host-online':
      return 'terminal.wakeOnLanHostOnline'
    case 'ssh-ready':
      return 'terminal.wakeOnLanSshReady'
    case 'unconfirmed':
      return 'terminal.wakeOnLanUnconfirmed'
    case 'checking':
    default:
      return 'terminal.wakeOnLanPreparing'
  }
}

interface RemoteTerminalPreparingNoticeProps {
  visible: boolean
  message?: string
}

export function RemoteTerminalPreparingNotice({
  visible,
  message = 'Preparing remote computer…',
}: RemoteTerminalPreparingNoticeProps): React.ReactElement | null {
  if (!visible) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-10 flex items-center justify-center bg-bg-tertiary/90 text-sm text-text-secondary"
    >
      <div className="flex items-center gap-2 rounded-md border border-border-visible bg-bg-tertiary/95 px-4 py-3 shadow-lg">
        <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
        <span>{message}</span>
      </div>
    </div>
  )
}

export interface TerminalOutputHandlerOptions {
  data: string
  term: {
    textarea?: Element | null
    write: (data: string) => void
  }
  attentionEnabled: boolean
  notificationsMuted: boolean
  isWindowFocused: boolean
  activeElement: Element | null
  markActivity: () => void
  clearActivity: () => void
}

export interface TerminalInputFocusListenerOptions {
  terminalInput: EventTarget | null | undefined
  textarea: Element | null | undefined
  isWindowFocused: () => boolean
  getActiveElement: () => Element | null
  attentionEnabled: () => boolean
  clearActivity: () => void
}

export function handleTerminalOutput({
  data,
  term,
  attentionEnabled,
  notificationsMuted,
  isWindowFocused,
  activeElement,
  markActivity,
  clearActivity,
}: TerminalOutputHandlerOptions): void {
  term.write(data)

  if (!attentionEnabled || notificationsMuted) return

  if (isTerminalInputAttended(isWindowFocused, term.textarea, activeElement)) {
    clearActivity()
    return
  }

  markActivity()
}

/**
 * Agent alerts are handled semantically by the main process. Keep them out of
 * the PTY stream so Yira never appends its own status text to the terminal.
 */
export function handleTerminalAgentAlert(
  _state: unknown,
  _term: { write: (data: string) => void },
): void {}

export function registerTerminalInputFocusListener({
  terminalInput,
  textarea,
  isWindowFocused,
  getActiveElement,
  attentionEnabled,
  clearActivity,
}: TerminalInputFocusListenerOptions): () => void {
  const handleFocus = () => {
    if (!isTerminalInputAttended(isWindowFocused(), textarea, getActiveElement())) return
    if (!attentionEnabled()) return
    clearActivity()
  }

  terminalInput?.addEventListener('focus', handleFocus)
  return () => terminalInput?.removeEventListener('focus', handleFocus)
}

export function shouldRegisterTerminalMarkdownLinks(
  connection: TileState['terminalConnection'],
  workspaceRootPath: string | undefined,
  hasOpenFileTile: boolean,
): boolean {
  return connection !== 'remote-ssh' && Boolean(workspaceRootPath?.trim()) && hasOpenFileTile
}

const EMPTY_RUNTIME_SNAPSHOT: TerminalRuntimeSnapshot = {
  preparing: false,
  reconnecting: false,
  exitEvent: null,
  error: null,
  title: null,
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function attachTerminalRuntimeHost(
  runtime: Pick<TerminalRuntime, 'attachHost'>,
  host: HTMLElement,
  viewOptions: TerminalRuntimeViewOptions,
  registry: Pick<TerminalRuntimeRegistry<TerminalRuntime>, 'park'>,
  target: TerminalSessionTarget,
): () => void {
  runtime.attachHost(host, viewOptions)
  return () => registry.park(target)
}

export function TerminalTileWrapper({
  tile,
  workspaceId,
  workspaceConfig,
  isFocused,
  edgeToEdge = false,
  readingColumn = false,
  children,
  connectOnly = false,
  copyOnSelect = false,
  isVisible = true,
  autoFocus = false,
  onFocus,
  onUpdate,
  onDelete,
  onOpenBrowserTile,
  onOpenFileTile,
}: Props): React.ReactElement {
  const { t } = useTranslation()
  const agentTextSend = useAgentTextSendContext()
  const {
    registry,
    createRuntime,
    getHoveredLinkTarget,
  } = useTerminalRuntimeApi()
  const containerRef = useRef<HTMLDivElement>(null)
  const target = useMemo<TerminalSessionTarget>(() => ({ workspaceId, tileId: tile.id }), [tile.id, workspaceId])
  const terminalConnection = tile.terminalConnection === 'remote-ssh' ? 'remote-ssh' : undefined
  const isRemoteSsh = terminalConnection === 'remote-ssh'
  const shouldPrepareRemote = isRemoteSsh && workspaceConfig.remoteTerminal?.wakeOnLan?.enabled === true
  const workspaceRootPath = workspaceConfig.rootFolderPath?.trim() ?? ''
  const attentionEnabled = useSettingsStore((s) => s.terminal.attentionEnabled)
  const attentionEnabledRef = useRef(attentionEnabled)
  const tileFontSizePx = useSettingsStore((s) => s.tileFontSizePx)
  const monoFontFamily = useSettingsStore((s) => s.monoFontFamily)
  const activeWindowBackgroundMaterial = useSettingsStore((s) => s.activeWindowBackgroundMaterial)
  const lightAppearance = useLightAppearance()
  const terminalThemeId = useSettingsStore((s) => resolveTerminalThemeId(s.terminal.themeId, s.themeId, lightAppearance))
  const [runtime, setRuntime] = useState<TerminalRuntime | null>(null)
  const [acquirePending, setAcquirePending] = useState(true)
  const [acquireError, setAcquireError] = useState<string | null>(null)
  const [acquireExitEvent, setAcquireExitEvent] = useState<TerminalExitEvent | null>(null)
  const [reconnectPending, setReconnectPending] = useState(false)
  const [acquireGeneration, setAcquireGeneration] = useState(0)
  const [preparationStatus, setPreparationStatus] = useState<RemotePreparationStatus | null>(null)
  // `searchRequest` counts shortcut presses; 0 means the search bar is closed.
  const [searchRequest, setSearchRequest] = useState(0)
  // Space on each side of the reading column, so overlays can line up with it.
  const [columnInset, setColumnInset] = useState<ReadingColumnInset>({ left: 0, right: 0 })
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number; selectionText: string; linkTarget?: TerminalLinkTarget } | null>(null)

  const onFocusRef = useRef(onFocus)
  const onOpenBrowserTileRef = useRef(onOpenBrowserTile)
  const onOpenFileTileRef = useRef(onOpenFileTile)
  onFocusRef.current = onFocus
  onOpenBrowserTileRef.current = onOpenBrowserTile
  onOpenFileTileRef.current = onOpenFileTile

  const runtimeOnFocus = useCallback(() => {
    onFocusRef.current()
  }, [])
  const runtimeOpenBrowserTile = useCallback((url: string) => {
    onOpenBrowserTileRef.current?.(url)
  }, [])
  const runtimeOpenFileTile = useCallback((relativePath: string, options?: FileTileOpenOptions) => {
    return onOpenFileTileRef.current?.(relativePath, options)
  }, [])
  const hasOpenFileTile = Boolean(onOpenFileTile)

  const createOptions = useMemo<TerminalCreateOptions>(() => ({
    shellProfileId: tile.shellProfileId ?? 'bash',
    connection: terminalConnection,
    remoteTerminal: isRemoteSsh ? workspaceConfig.remoteTerminal : undefined,
    remoteStartupCommand: isRemoteSsh ? tile.startupCommand : undefined,
    workspaceId: workspaceId || undefined,
    workspaceDir: isRemoteSsh ? undefined : workspaceConfig.rootFolderPath,
    wslStartInHome: !isRemoteSsh && tile.shellProfileId === 'wsl' && !workspaceConfig.rootFolderPath,
    initialCommand: isRemoteSsh ? undefined : buildTerminalStartupCommand(tile, workspaceConfig),
    terminalHistoryEnabled: workspaceConfig.terminalHistoryEnabled !== false,
    agent: isRemoteSsh ? undefined : tile.agent,
    agentProviderConfig: !isRemoteSsh && tile.agent
      ? workspaceConfig.agentProviders[tile.agent.provider]
      : undefined,
  }), [
    isRemoteSsh,
    terminalConnection,
    tile.agent,
    tile.shellProfileId,
    tile.startupCommand,
    workspaceConfig,
    workspaceId,
  ])

  const viewOptions = useMemo<TerminalRuntimeViewOptions>(() => ({
    visible: isVisible,
    edgeToEdge,
    maxColumns: readingColumn ? READING_MODE_COLUMNS : undefined,
    onColumnInsetChange: setColumnInset,
    autoFocus,
    fontSize: tileFontSizePx,
    fontFamily: buildFontStack(monoFontFamily, DEFAULT_MONO_FONT_STACK),
    themeId: terminalThemeId,
    translucent: activeWindowBackgroundMaterial !== 'none',
    notificationsMuted: tile.notificationsMuted === true,
    workspaceRootPath,
    onFocus: runtimeOnFocus,
    onOpenBrowserTile: runtimeOpenBrowserTile,
    onOpenFileTile: hasOpenFileTile ? runtimeOpenFileTile : undefined,
  }), [
    autoFocus,
    edgeToEdge,
    readingColumn,
    isVisible,
    runtimeOnFocus,
    runtimeOpenBrowserTile,
    runtimeOpenFileTile,
    hasOpenFileTile,
    terminalThemeId,
    tile.notificationsMuted,
    activeWindowBackgroundMaterial,
    tileFontSizePx,
    monoFontFamily,
    workspaceRootPath,
  ])

  const activeRuntime = runtime && runtime.target.workspaceId === target.workspaceId && runtime.target.tileId === target.tileId
    ? runtime
    : null
  const activeRuntimeRef = useRef<TerminalRuntime | null>(null)
  activeRuntimeRef.current = activeRuntime

  useEffect(() => {
    setSearchRequest(0)
    return activeRuntime?.subscribeSearchRequests(() => setSearchRequest((current) => current + 1))
  }, [activeRuntime])

  const pendingSnapshot = useMemo<TerminalRuntimeSnapshot>(() => ({
    ...EMPTY_RUNTIME_SNAPSHOT,
    preparing: acquirePending || reconnectPending,
    reconnecting: reconnectPending,
    exitEvent: reconnectPending ? null : acquireExitEvent,
    error: acquireError,
  }), [acquireError, acquireExitEvent, acquirePending, reconnectPending])
  const subscribeToRuntime = useCallback((listener: () => void): (() => void) => (
    activeRuntime?.subscribe(listener) ?? (() => {})
  ), [activeRuntime])
  const getRuntimeSnapshot = useCallback((): TerminalRuntimeSnapshot => (
    activeRuntime?.getSnapshot() ?? pendingSnapshot
  ), [activeRuntime, pendingSnapshot])
  const runtimeSnapshot = useSyncExternalStore(
    subscribeToRuntime,
    getRuntimeSnapshot,
    getRuntimeSnapshot,
  )
  const snapshot = useMemo<TerminalRuntimeSnapshot>(() => {
    if (!activeRuntime) return pendingSnapshot
    if (!reconnectPending) return runtimeSnapshot

    return {
      ...runtimeSnapshot,
      preparing: true,
      reconnecting: true,
      exitEvent: null,
      error: acquireError ?? runtimeSnapshot.error,
    }
  }, [acquireError, activeRuntime, pendingSnapshot, reconnectPending, runtimeSnapshot])

  const closeOnAgentExit = !connectOnly && shouldCloseExitedAgentTile(tile, snapshot.exitEvent)
  const onDeleteRef = useRef(onDelete)
  onDeleteRef.current = onDelete
  const isAgentsViewSession = tile.agent?.surface === 'agents-view'
  const restartAgentTerminal = useCallback(async () => {
    setAcquirePending(true)
    setAcquireError(null)
    setAcquireExitEvent(null)
    setRuntime(null)

    try {
      await destroyTerminalRuntime(registry, target, true, window.electron.terminal.destroyCurrent)
      setAcquireGeneration((generation) => generation + 1)
    } catch (error) {
      console.error('[TerminalTile] Failed to restart agent terminal:', error)
      setAcquirePending(false)
      setAcquireError(getErrorMessage(error))
    }
  }, [registry, target])
  useEffect(() => {
    if (!closeOnAgentExit) return
    // Parked tiles of another workspace close once their workspace is active again.
    if (useCanvasStore.getState().activeWorkspaceId !== workspaceId) return
    // Canvas tiles stay in the workspace, so confirm before removing them.
    // Keeping the tile relaunches the agent, resuming its conversation when one was saved.
    const requestClose = onDeleteRef.current
    if (requestClose && !isAgentsViewSession) {
      void Promise.resolve(requestClose()).then((closed) => {
        if (closed === false) void restartAgentTerminal()
      })
      return
    }
    void destroyTerminalRuntime(registry, target, true, window.electron.terminal.destroyCurrent)
      .finally(() => useCanvasStore.getState().removeTile(tile.id))
  }, [closeOnAgentExit, isAgentsViewSession, registry, restartAgentTerminal, target, tile.id, workspaceId])

  const clearAttentionIfAttended = useCallback(() => {
    const terminalInput = activeRuntimeRef.current?.terminal?.textarea
    const isWindowFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true
    const attended = isTerminalInputAttended(isWindowFocused, terminalInput, document.activeElement)
      || (isWindowFocused && isAgentRowFocusedForTile(tile.id))
    if (!attended) return
    // The setting below only rules the output counter, not the agent alert.
    void activeRuntimeRef.current?.acknowledgeAgentAlert()
    if (!attentionEnabledRef.current) return

    useCanvasStore.getState().clearTerminalAttention(tile.id)
  }, [tile.id])

  const focusTerminal = useCallback(() => {
    const currentRuntime = activeRuntimeRef.current
    if (currentRuntime) {
      currentRuntime.focus()
      return
    }
    onFocusRef.current()
  }, [])

  const openMarkdownFileTile = useCallback((relativePath: string, options: FileTileOpenOptions = { markdownView: 'preview' }): void | Promise<void> => {
    const currentRuntime = activeRuntimeRef.current
    if (currentRuntime) return currentRuntime.openFileTile(relativePath, options)
    const openFileTile = onOpenFileTileRef.current
    if (!openFileTile) return

    try {
      return Promise.resolve(openFileTile(relativePath, options)).catch((error: unknown) => {
        console.error('[TerminalTile] Failed to open Markdown file tile:', error)
      })
    } catch (error) {
      console.error('[TerminalTile] Failed to open Markdown file tile:', error)
    }
  }, [])

  const copySelection = useCallback(async (selectionSnapshot?: string) => {
    const currentRuntime = activeRuntimeRef.current
    const selection = selectionSnapshot ?? (currentRuntime?.hasSelection() ? currentRuntime.getSelection() : '')
    if (!selection) return
    currentRuntime?.focus()
    try {
      await window.electron.clipboard.writeText(selection)
    } catch (error) {
      console.error('[TerminalTile] Failed to copy terminal selection:', error)
    }
  }, [])

  // The drag can end outside the terminal, so listen for that mouseup on the window.
  const copySelectionOnMouseUp = useCallback(() => {
    window.addEventListener('mouseup', () => {
      const currentRuntime = activeRuntimeRef.current
      if (!currentRuntime?.hasSelection()) return
      void window.electron.clipboard.writeText(currentRuntime.getSelection()).catch((error: unknown) => {
        console.error('[TerminalTile] Failed to copy terminal selection:', error)
      })
    }, { once: true })
  }, [])

  const pasteClipboard = useCallback(async () => {
    const currentRuntime = activeRuntimeRef.current
    if (!currentRuntime) return
    const text = await readTerminalPasteData(window.electron.clipboard, { allowImage: !isRemoteSsh })
    if (!text) return
    currentRuntime.focus()
    currentRuntime.paste(text)
  }, [isRemoteSsh])

  const reconnectRemoteTerminal = useCallback(async () => {
    const currentRuntime = activeRuntimeRef.current
    if (!isRemoteSsh || reconnectPending || snapshot.reconnecting) return

    setReconnectPending(true)
    setAcquirePending(true)
    setAcquireError(null)
    setAcquireExitEvent(null)
    setPreparationStatus(shouldPrepareRemote ? 'checking' : null)
    currentRuntime?.setReconnecting(true)
    setRuntime(null)

    try {
      await registry.destroy(target)
      setAcquireGeneration((generation) => generation + 1)
    } catch (error) {
      const message = getErrorMessage(error)
      console.error('[TerminalTile] Failed to restart remote SSH terminal:', error)
      setReconnectPending(false)
      setAcquirePending(false)
      setAcquireError(message)
      setAcquireExitEvent({ exitCode: -1 })
    }
  }, [isRemoteSsh, reconnectPending, registry, shouldPrepareRemote, snapshot.reconnecting, target])

  useEffect(() => {
    attentionEnabledRef.current = attentionEnabled
    if (!attentionEnabled) return
    clearAttentionIfAttended()
  }, [attentionEnabled, clearAttentionIfAttended])

  useEffect(() => {
    if (tile.notificationsMuted !== true) return
    useCanvasStore.getState().clearTerminalAttention(tile.id)
  }, [tile.id, tile.notificationsMuted])

  useEffect(() => {
    window.addEventListener('focus', clearAttentionIfAttended)
    return () => window.removeEventListener('focus', clearAttentionIfAttended)
  }, [clearAttentionIfAttended])

  useEffect(() => {
    let active = true
    setRuntime(null)
    setAcquirePending(true)
    setAcquireError(null)
    setAcquireExitEvent(null)
    setPreparationStatus(shouldPrepareRemote ? 'checking' : null)

    let preparationProgressCleanup: (() => void) | null = null

    // Main may start a new conversation instead of resuming the saved one.
    // Keep the tile on the conversation that is actually running.
    const syncAgentSessionId = (agentSessionId: string | undefined): void => {
      const state = useCanvasStore.getState()
      if (agentSessionId === undefined || state.activeWorkspaceId !== workspaceId) return
      const agent = state.tiles.find((candidate) => candidate.id === tile.id)?.agent
      if (agent?.sessionId === undefined || agent.sessionId === agentSessionId) return
      state.updateTile(tile.id, { agent: { ...agent, sessionId: agentSessionId } })
    }

    const releasePreparationProgress = (): void => {
      const cleanup = preparationProgressCleanup
      preparationProgressCleanup = null
      cleanup?.()
    }

    const subscribeToPreparationProgress = (): void => {
      if (!active || !shouldPrepareRemote || preparationProgressCleanup) return

      preparationProgressCleanup = subscribeToRemotePreparationProgress(
        window.electron.terminal.onPreparationProgress,
        target.workspaceId,
        (status) => {
          if (!active) return
          setPreparationStatus(status)
        },
      )
    }

    // Subscribe before acquire. A shared registry creation may already be
    // running, so this tile must be ready for its progress events.
    subscribeToPreparationProgress()

    const request: TerminalRuntimeCreateRequest = {
      target,
      createOptions,
      viewOptions,
      markdownBaseDirectory: tile.agent?.cwd ?? '',
    }
    const create = async (): Promise<TerminalRuntime> => {
      if (connectOnly && !target.tileId.startsWith('script-')) {
        throw new Error('Only existing workspace script sessions can be connected')
      }
      if (shouldPrepareRemote) {
        await window.electron.terminal.prepareRemote(target.workspaceId)
      }
      return createRuntime(request)
    }

    registry.acquire(target, create).then(
      (nextRuntime) => {
        releasePreparationProgress()
        if (!active) return
        syncAgentSessionId(nextRuntime.agentSessionId)
        setRuntime(nextRuntime)
        setAcquirePending(false)
        setAcquireError(null)
        setAcquireExitEvent(null)
        setReconnectPending(false)
        setPreparationStatus(null)
      },
      (error: unknown) => {
        releasePreparationProgress()
        if (!active) return
        const message = getErrorMessage(error)
        setAcquirePending(false)
        setAcquireError(message)
        if (isRemoteSsh) setAcquireExitEvent({ exitCode: -1 })
        setReconnectPending(false)
      },
    )

    return () => {
      active = false
      releasePreparationProgress()
    }
  // `viewOptions` is intentionally captured when a target starts. Mutable view
  // callbacks and dimensions are applied by the layout effect below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acquireGeneration, connectOnly, target])

  // Park in a layout cleanup so the runtime root moves to the parking root
  // before React removes the host DOM node. This is also the pending-creation
  // cancellation path: the registry parks the runtime when it becomes ready.
  const attachedRuntimeRef = useRef<TerminalRuntime | null>(null)
  const hostCleanupRef = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    return () => {
      const cleanup = hostCleanupRef.current
      hostCleanupRef.current = null
      attachedRuntimeRef.current = null
      if (cleanup) cleanup()
      else registry.park(target)
    }
  }, [registry, target])

  useLayoutEffect(() => {
    const runtime = activeRuntime
    const host = containerRef.current
    if (!runtime || !host) {
      const cleanup = hostCleanupRef.current
      hostCleanupRef.current = null
      attachedRuntimeRef.current = null
      cleanup?.()
      return
    }

    if (attachedRuntimeRef.current !== runtime) {
      const cleanup = hostCleanupRef.current
      hostCleanupRef.current = null
      cleanup?.()
      attachedRuntimeRef.current = runtime
      hostCleanupRef.current = attachTerminalRuntimeHost(runtime, host, viewOptions, registry, target)
      return
    }

    runtime.updateView(viewOptions)
  }, [activeRuntime, registry, target, viewOptions])

  useEffect(() => {
    if (!activeRuntime) return
    if (isFocused && !autoFocus && !isAgentListFocused()) activeRuntime.focus()
  }, [activeRuntime, autoFocus, isFocused])

  useEffect(() => {
    if (!activeRuntime) return
    const state = useCanvasStore.getState()
    if (state.activeWorkspaceId !== workspaceId) return
    if (snapshot.title === null) state.clearTerminalTitle(tile.id)
    else state.setTerminalTitle(tile.id, snapshot.title)
  }, [activeRuntime, snapshot.title, tile.id, workspaceId])

  const menuItems: MenuItem[] = buildTerminalContextMenuItems({
    translate: (key) => t(key),
    selectedText: menuPosition?.selectionText ?? '',
    notificationsMuted: tile.notificationsMuted === true,
    linkTarget: menuPosition?.linkTarget,
    onCopySelection: () => {
      void copySelection(menuPosition?.selectionText)
    },
    onPaste: () => {
      void pasteClipboard()
    },
    onSelectAll: () => {
      const currentRuntime = activeRuntimeRef.current
      currentRuntime?.focus()
      currentRuntime?.selectAll()
    },
    onToggleNotifications: () => {
      onUpdate({ notificationsMuted: tile.notificationsMuted ? undefined : true })
    },
    onSendToPrompt: agentTextSend
      ? () => agentTextSend.sendText(menuPosition?.selectionText ?? '')
      : undefined,
    onOpenBrowserTile: onOpenBrowserTile
      ? (url) => {
          const currentRuntime = activeRuntimeRef.current
          if (currentRuntime) currentRuntime.openBrowserTile(url)
          else onOpenBrowserTileRef.current?.(url)
        }
      : undefined,
    onOpenFileTile: openMarkdownFileTile,
    onOpenExternal: (url) => {
      void window.electron.shell.openExternal(url).catch((error: unknown) => {
        console.error('[TerminalTile] Failed to open terminal link externally:', error)
      })
    },
    onCopyLink: (url) => {
      void window.electron.clipboard.writeText(url).catch((error: unknown) => {
        console.error('[TerminalTile] Failed to copy terminal link:', error)
      })
    },
  })

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="h-full w-full"
        data-terminal-title={snapshot.title ?? undefined}
        style={{
          background: readingColumn
            ? 'var(--bg-primary)'
            : getTerminalContainerBackground(terminalThemeId, activeWindowBackgroundMaterial !== 'none'),
          overflow: 'hidden',
        }}
        onMouseDown={(event) => {
          focusTerminal()
          if (copyOnSelect && event.button === 0) copySelectionOnMouseUp()
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          focusTerminal()
          const currentRuntime = activeRuntimeRef.current
          const selectionText = currentRuntime?.hasSelection() ? currentRuntime.getSelection() : ''
          setMenuPosition({
            x: event.clientX,
            y: event.clientY,
            selectionText,
            linkTarget: getHoveredLinkTarget(target),
          })
        }}
      />
      <RemoteTerminalPreparingNotice
        visible={isRemoteSsh && snapshot.preparing}
        message={t(getRemotePreparationMessageKey(preparationStatus ?? 'checking'))}
      />
      <RemoteTerminalReconnectNotice
        visible={!snapshot.preparing && isRemoteSsh && (snapshot.exitEvent !== null || snapshot.reconnecting)}
        reconnecting={snapshot.reconnecting}
        message={t('terminal.sshConnectionClosed', 'SSH connection closed')}
        reconnectLabel={t('terminal.reconnect', 'Reconnect')}
        reconnectingLabel={t('terminal.reconnecting', 'Reconnecting…')}
        onReconnect={() => {
          void reconnectRemoteTerminal()
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={readingColumn ? { left: columnInset.left, right: columnInset.right } : undefined}
      >
        {activeRuntime && searchRequest > 0 && (
          <TerminalSearchBar
            runtime={activeRuntime}
            openRequest={searchRequest}
            onClose={() => setSearchRequest(0)}
          />
        )}
        {children}
      </div>
      {menuPosition && (
        <ContextMenu
          x={menuPosition.x}
          y={menuPosition.y}
          items={menuItems}
          onClose={() => setMenuPosition(null)}
        />
      )}
      {snapshot.error && (
        <div
          role="alert"
          className="absolute inset-x-3 bottom-3 z-20 flex items-start gap-2 rounded-md border border-red-400/50 bg-red-950/80 py-2 pl-3 pr-2 text-xs text-red-200"
        >
          <span className="min-w-0 flex-1 wrap-break-word">{snapshot.error}</span>
          <button
            type="button"
            aria-label={t('common.close')}
            title={t('common.close')}
            className="shrink-0 rounded-sm p-0.5 text-red-200/80 hover:bg-red-400/20 hover:text-red-100"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              activeRuntimeRef.current?.clearError()
              setAcquireError(null)
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
