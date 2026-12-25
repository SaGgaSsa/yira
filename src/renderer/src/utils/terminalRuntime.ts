import type {
  FileTileOpenOptions,
  TerminalCreateOptions,
  TerminalCreateResult,
  TerminalExitEvent,
} from '@shared/types'
import { sameTerminalSessionIdentity, type TerminalSessionIdentity, type TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import { DEFAULT_TERMINAL_THEME_ID, type TerminalThemeId } from '@shared/terminalThemes'
import { DEFAULT_MONO_FONT_STACK } from '@shared/userSettings'
import { isAgentListFocused, isAgentRowFocusedForTile } from './agentListFocus'
import { createTerminalFitScheduler, type TerminalFitAddonLike, type TerminalFitResult } from './terminalFitScheduler'
import { createTerminalReplayController, type TerminalReplayController } from './terminalReplay'
import { sanitizeTerminalReplayBuffer } from './terminalReplaySanitizer'
import { getTerminalContainerBackground, getTerminalSearchDecorations, getXtermTheme } from './terminalTheme'
import type { TerminalRuntimeHandle } from './terminalRuntimeRegistry'

export interface TerminalLike {
  readonly cols: number
  readonly rows: number
  readonly textarea?: Element | null
  readonly options: {
    fontSize?: number
    fontFamily?: string
    theme?: unknown
  }
  resize?: (cols: number, rows: number) => void
  loadAddon: (addon: any) => void
  open: (container: HTMLElement) => void
  write: (data: string, callback?: () => void) => void
  refresh: (start: number, end: number) => void
  dispose: () => void
  focus: () => void
  hasSelection: () => boolean
  getSelection: () => string
  selectAll: () => void
  paste: (data: string) => void
  onData?: (callback: (data: string) => void) => DisposableLike
  onTitleChange?: (callback: (title: string) => void) => DisposableLike
}

export type FitAddonLike = TerminalFitAddonLike

export interface TerminalSearchOptions {
  caseSensitive: boolean
  wholeWord: boolean
  regex: boolean
  /** Keep the current match while it still matches the growing term. Only affects `findNext`. */
  incremental?: boolean
}

export interface TerminalSearchResults {
  /** Index of the active match, or -1 when there is none or the highlight limit was exceeded. */
  resultIndex: number
  resultCount: number
}

type SearchAddonOptions = TerminalSearchOptions & {
  decorations: ReturnType<typeof getTerminalSearchDecorations>
}

export interface SearchAddonLike {
  findNext: (term: string, options: SearchAddonOptions) => boolean
  findPrevious: (term: string, options: SearchAddonOptions) => boolean
  clearDecorations: () => void
  onDidChangeResults: (callback: (results: TerminalSearchResults) => void) => DisposableLike
}

export interface ResizeObserverLike {
  observe: (target: HTMLElement) => void
  disconnect: () => void
}

export interface TerminalRuntimeSnapshot {
  preparing: boolean
  reconnecting: boolean
  exitEvent: TerminalExitEvent | null
  error: string | null
  title: string | null
}

export interface TerminalRuntimeViewOptions {
  visible: boolean
  edgeToEdge: boolean
  /** Limits the terminal to this many columns, centered in the host. Unset means the full host width. */
  maxColumns?: number
  /** Reports the space left on each side of the column (0 when the terminal fills the host). */
  onColumnInsetChange?: (inset: ReadingColumnInset) => void
  autoFocus: boolean
  fontSize: number
  /** CSS font stack, including the configured family and the bundled fallback. */
  fontFamily: string
  themeId: TerminalThemeId
  translucent?: boolean
  notificationsMuted: boolean
  workspaceRootPath: string
  onFocus: () => void
  onOpenBrowserTile?: (url: string) => void
  onOpenFileTile?: (relativePath: string, options?: FileTileOpenOptions) => void | Promise<void>
}

export interface TerminalRuntimeDependencies {
  bridge: Window['electron']['terminal']
  createElement: () => HTMLDivElement
  createTerminal: (options: { cols: number; rows: number }) => TerminalLike
  createFitAddon: () => FitAddonLike
  /** Optional: runtimes without a search addon ignore search calls. */
  createSearchAddon?: () => SearchAddonLike
  createResizeObserver: (callback: () => void) => ResizeObserverLike
  getParkingRoot: () => HTMLElement | null
  whenFontsReady: () => Promise<void>
  onActivity: (target: TerminalSessionTarget) => void
  onClearActivity: (target: TerminalSessionTarget) => void
  /**
   * Reports PTY output chunks that survive the input/resize grace filter.
   * Chunks arriving within OUTPUT_ACTIVITY_INPUT_GRACE_MS after user input
   * or a resize (echo, redraws) still reach xterm and activity counters,
   * but do not report recent output. Invoked before the focus and
   * mute checks, so muted, focused and attention-disabled terminals still
   * report recent output. No output text is stored here.
   */
  onOutput?: (target: TerminalSessionTarget) => void
  onTitle: (target: TerminalSessionTarget, title: string | null) => void
  reportError: (target: TerminalSessionTarget, operation: string, error: unknown) => void
  /** Optional test seam. The runtime uses the application scheduler by default. */
  createFitScheduler?: () => TerminalFitSchedulerLike
  /** Optional direct scheduler injection for hosts that own the scheduler. */
  fitScheduler?: TerminalFitSchedulerLike
  /** Optional test seam for the output activity grace filter. Defaults to Date.now. */
  now?: () => number
}

export interface TerminalFitSchedulerLike {
  requestFit: (
    fitAddon: FitAddonLike,
    resizeTerminal: (cols: number, rows: number) => void,
    onComplete?: (result: TerminalFitResult) => void,
    getTerminalSize?: () => { cols: number; rows: number } | null | undefined,
  ) => void
  cancelPending: () => void
  setKnownDimensions?: (dimensions: { cols: number; rows: number }) => void
  notifyResizeFailure?: (dimensions: { cols: number; rows: number }) => void
}

export interface TerminalRuntimeCreateOptions {
  target: TerminalSessionTarget
  createOptions: TerminalCreateOptions
  dependencies: TerminalRuntimeDependencies
  viewOptions?: TerminalRuntimeViewOptions
}

export interface TerminalRuntimeFlatCreateOptions
  extends Partial<TerminalRuntimeDependencies> {
  target: TerminalSessionTarget
  createOptions: TerminalCreateOptions
  dependencies?: TerminalRuntimeDependencies
  deps?: TerminalRuntimeDependencies
  viewOptions?: TerminalRuntimeViewOptions
  view?: TerminalRuntimeViewOptions
  options?: TerminalRuntimeViewOptions
}

/** Alias retained for callers that use the shorter factory-options name. */
export type TerminalRuntimeOptions = TerminalRuntimeCreateOptions

export interface TerminalRuntime extends TerminalRuntimeHandle {
  readonly terminal: TerminalLike
  readonly runtimeRoot: HTMLDivElement
  /** Conversation the agent runs, which can differ from the one the tile asked for. */
  readonly agentSessionId?: string
  startReplay: (result: Pick<TerminalCreateResult, 'buffer' | 'exitEvent'>) => void
  attachHost: (host: HTMLElement | null, options?: TerminalRuntimeViewOptions) => void
  updateView: (options: TerminalRuntimeViewOptions) => void
  focus: () => void
  hasSelection: () => boolean
  getSelection: () => string
  selectAll: () => void
  paste: (data: string) => void
  /** Search the buffer and highlight every match. Returns whether a match was found. */
  findNext: (term: string, options: TerminalSearchOptions) => boolean
  findPrevious: (term: string, options: TerminalSearchOptions) => boolean
  /** Remove the highlights and the match selection. */
  clearSearch: () => void
  subscribeSearchResults: (listener: (results: TerminalSearchResults) => void) => () => void
  /** Ask the host UI to open (or refocus) the search bar for this terminal. */
  requestSearch: () => void
  subscribeSearchRequests: (listener: () => void) => () => void
  setReconnecting: (reconnecting: boolean) => void
  acknowledgeAgentAlert: () => Promise<void>
  openBrowserTile: (url: string) => void
  openFileTile: (relativePath: string, options?: FileTileOpenOptions) => void | Promise<void>
  clearError: () => void
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => TerminalRuntimeSnapshot
}

type DisposableLike = { dispose: () => void } | (() => void) | void

/** Terminal width, in columns, that reading mode limits agent output to. */
export const READING_MODE_COLUMNS = 110

export interface ReadingColumnInset {
  left: number
  right: number
}

interface ReadingColumnPlacementInput {
  /** Host position and width in the window, in CSS pixels. */
  hostLeft: number
  hostWidth: number
  viewportWidth: number
  columnWidth: number
  /** Width of the text cells and the padding before them, so the text itself is centered. */
  screenWidth: number
  paddingLeft: number
}

/**
 * Left offset of the reading column inside its host. The text is centered on
 * the window, so opening or closing the side panels does not move it, and it
 * only shifts when a panel leaves no room for it on that side.
 */
export function resolveReadingColumnLeft({
  hostLeft,
  hostWidth,
  viewportWidth,
  columnWidth,
  screenWidth,
  paddingLeft,
}: ReadingColumnPlacementInput): number {
  const maxLeft = Math.max(0, hostWidth - columnWidth)
  const centeredLeft = (viewportWidth - screenWidth) / 2 - paddingLeft - hostLeft
  return Math.round(Math.min(maxLeft, Math.max(0, centeredLeft)))
}

/** Number of processed output chars before renderer confirms progress to main. */
export const ACK_CHUNK_CHARS = 32 * 1024

/** Grace window after user input or resize where PTY echo/redraws do not count as recent output. */
export const OUTPUT_ACTIVITY_INPUT_GRACE_MS = 300

const DEFAULT_VIEW_OPTIONS: TerminalRuntimeViewOptions = {
  visible: false,
  edgeToEdge: false,
  autoFocus: false,
  fontSize: 14,
  fontFamily: DEFAULT_MONO_FONT_STACK,
  themeId: DEFAULT_TERMINAL_THEME_ID,
  notificationsMuted: false,
  workspaceRootPath: '',
  onFocus: () => {},
}

function disposeListener(disposable: DisposableLike): void {
  if (!disposable) return

  try {
    if (typeof disposable === 'function') disposable()
    else disposable.dispose()
  } catch {
    // Listener disposal must not prevent the remaining renderer cleanup.
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function setRuntimeRootPadding(runtimeRoot: HTMLElement, edgeToEdge: boolean): void {
  const xtermElement = runtimeRoot.querySelector?.('.xterm') as HTMLElement | null | undefined
  if (!xtermElement) return

  const horizontalPadding = edgeToEdge ? '0px' : '14px'
  const verticalPadding = edgeToEdge ? '0px' : '12px'
  xtermElement.style.paddingLeft = horizontalPadding
  xtermElement.style.paddingRight = horizontalPadding
  xtermElement.style.paddingTop = verticalPadding
  xtermElement.style.paddingBottom = verticalPadding
}

/**
 * Places the xterm element at `widthPx`, centered on the window, or restores
 * the full host width when null. The element paints the terminal background
 * itself because the host shows the application background around the column.
 * Returns the space left on each side of the column.
 */
function setRuntimeReadingColumn(
  runtimeRoot: HTMLElement,
  widthPx: number | null,
  options: TerminalRuntimeViewOptions,
): ReadingColumnInset {
  const xtermElement = runtimeRoot.querySelector?.('.xterm') as HTMLElement | null | undefined
  if (!xtermElement) return { left: 0, right: 0 }

  const active = options.maxColumns !== undefined
  xtermElement.classList?.toggle('xterm-reading-column', active)
  xtermElement.style.backgroundColor = active
    ? getTerminalContainerBackground(options.themeId, options.translucent === true)
    : ''
  xtermElement.style.width = widthPx === null ? '' : `${widthPx}px`
  xtermElement.style.height = active ? '100%' : ''
  xtermElement.style.marginRight = ''
  if (widthPx === null) {
    xtermElement.style.marginLeft = ''
    return { left: 0, right: 0 }
  }

  const hostWidth = runtimeRoot.clientWidth
  const screen = runtimeRoot.querySelector?.('.xterm-screen') as HTMLElement | null | undefined
  const left = resolveReadingColumnLeft({
    hostLeft: runtimeRoot.getBoundingClientRect?.().left ?? 0,
    hostWidth,
    viewportWidth: runtimeRoot.ownerDocument?.defaultView?.innerWidth ?? hostWidth,
    columnWidth: widthPx,
    screenWidth: screen?.offsetWidth ?? widthPx,
    paddingLeft: Number.parseFloat(xtermElement.style.paddingLeft) || 0,
  })
  xtermElement.style.marginLeft = `${left}px`
  return { left, right: Math.max(0, Math.round(hostWidth - widthPx - left)) }
}

/**
 * Width of one cell in CSS pixels, read from the rendered screen so it follows font size.
 * Layout width, not the bounding box, so a scaled Canvas ancestor does not skew it.
 */
function measureCellWidth(runtimeRoot: HTMLElement, cols: number): number | null {
  const screen = runtimeRoot.querySelector?.('.xterm-screen') as HTMLElement | null | undefined
  const width = screen?.offsetWidth
  if (!width || !Number.isFinite(width) || cols <= 0) return null
  return width / cols
}

function applyTerminalOptions(
  runtimeRoot: HTMLElement,
  terminal: TerminalLike,
  options: TerminalRuntimeViewOptions,
): void {
  terminal.options.fontSize = options.fontSize
  terminal.options.fontFamily = options.fontFamily
  terminal.options.theme = getXtermTheme(options.themeId, options.translucent === true)
  setRuntimeRootPadding(runtimeRoot, options.edgeToEdge)
}

function isElementFocused(element: Element | null | undefined): boolean {
  if (!element || typeof document === 'undefined') return false

  try {
    return document.hasFocus() && document.activeElement === element
  } catch {
    return false
  }
}

function report(
  dependencies: TerminalRuntimeDependencies,
  target: TerminalSessionTarget,
  operation: string,
  error: unknown,
): void {
  try {
    dependencies.reportError(target, operation, error)
  } catch {
    // Error reporting is an integration boundary and must not break cleanup.
  }
}

function mergeViewOptions(
  current: TerminalRuntimeViewOptions,
  next: TerminalRuntimeViewOptions | undefined,
): TerminalRuntimeViewOptions {
  return next ? { ...current, ...next } : current
}

function normalizeFactoryInput(
  input: TerminalRuntimeCreateOptions | TerminalRuntimeFlatCreateOptions,
): TerminalRuntimeCreateOptions {
  const candidate = input as TerminalRuntimeFlatCreateOptions
  const dependencies = candidate.dependencies
    ?? candidate.deps
    ?? ({
      bridge: candidate.bridge,
      createElement: candidate.createElement,
      createTerminal: candidate.createTerminal,
      createFitAddon: candidate.createFitAddon,
      createResizeObserver: candidate.createResizeObserver,
      getParkingRoot: candidate.getParkingRoot,
      whenFontsReady: candidate.whenFontsReady,
      onActivity: candidate.onActivity,
      onClearActivity: candidate.onClearActivity,
      onOutput: candidate.onOutput,
      onTitle: candidate.onTitle,
      reportError: candidate.reportError,
      createFitScheduler: candidate.createFitScheduler,
      fitScheduler: candidate.fitScheduler,
      now: candidate.now,
    } as TerminalRuntimeDependencies)

  return {
    target: candidate.target,
    createOptions: candidate.createOptions,
    dependencies,
    viewOptions: candidate.viewOptions ?? candidate.view ?? candidate.options,
  }
}

function createRuntime(
  target: TerminalSessionTarget,
  dependencies: TerminalRuntimeDependencies,
  initialViewOptions: TerminalRuntimeViewOptions,
  created: TerminalCreateResult,
  terminal: TerminalLike,
  xtermFitAddon: FitAddonLike,
  searchAddon: SearchAddonLike | null,
  runtimeRoot: HTMLDivElement,
): TerminalRuntime {
  let currentIdentity: TerminalSessionIdentity | null = created.identity
  let currentViewOptions = initialViewOptions
  let currentHost: HTMLElement | null = null
  let resizeObserver: ResizeObserverLike | null = null
  let replayController: TerminalReplayController | null = null
  let replayComplete = false
  let replayStarted = false
  let fitDirty = true
  let forceRefresh = false
  let pendingFocusAfterFit = false
  let pendingVisualRefresh = false
  let pendingGeometricPaint = false
  let didFirstPaint = false
  let inFlightResize: Promise<boolean> | null = null
  let resizeGeneration = 0
  let observedHost: HTMLElement | null = null
  let processExited = false
  let disposed = false
  let disposePromise: Promise<void> | null = null
  let fontWaitGeneration = 0
  const listeners = new Set<() => void>()
  const searchResultListeners = new Set<(results: TerminalSearchResults) => void>()
  const searchRequestListeners = new Set<() => void>()
  const fitScheduler = dependencies.createFitScheduler?.()
    ?? dependencies.fitScheduler
    ?? createTerminalFitScheduler({
      initialDimensions: { cols: created.cols, rows: created.rows },
    })
  try {
    fitScheduler.setKnownDimensions?.({ cols: created.cols, rows: created.rows })
  } catch {
    // Seeding is best-effort; scheduler still converges via sampling.
  }

  let snapshot: TerminalRuntimeSnapshot = {
    preparing: true,
    reconnecting: false,
    exitEvent: null,
    error: null,
    title: null,
  }

  const dataDisposers: DisposableLike[] = []
  const now = dependencies.now ?? Date.now
  let lastInputAt = Number.NEGATIVE_INFINITY
  let lastResizeAt = Number.NEGATIVE_INFINITY

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // One subscriber must not prevent the remaining subscribers from updating.
      }
    }
  }

  const updateSnapshot = (patch: Partial<TerminalRuntimeSnapshot>): void => {
    if (disposed) return
    snapshot = { ...snapshot, ...patch }
    notify()
  }

  const isCurrentIdentity = (identity: TerminalSessionIdentity): boolean => (
    !disposed
    && currentIdentity !== null
    && sameTerminalSessionIdentity(currentIdentity, identity)
  )

  const handleError = (operation: string, error: unknown): void => {
    updateSnapshot({ error: errorMessage(error) })
    report(dependencies, target, operation, error)
  }

  const clearError = (): void => {
    if (snapshot.error !== null) updateSnapshot({ error: null })
  }

  const writeInput = (identity: TerminalSessionIdentity, data: string): void => {
    if (!isCurrentIdentity(identity) || processExited) return

    lastInputAt = now()
    // Operation errors are transient; typing in the terminal dismisses them.
    clearError()
    try {
      void Promise.resolve(dependencies.bridge.write(identity, data)).catch((error: unknown) => {
        if (!isCurrentIdentity(identity)) return
        handleError('write', error)
      })
    } catch (error) {
      handleError('write', error)
    }
  }

  let pendingAckChars = 0

  const processOutput = (identity: TerminalSessionIdentity, data: string): void => {
    if (!isCurrentIdentity(identity)) {
      pendingAckChars = 0
      return
    }

    try {
      terminal.write(data, () => {
        if (disposed || !isCurrentIdentity(identity)) {
          pendingAckChars = 0
          return
        }
        pendingAckChars += data.length
        if (pendingAckChars < ACK_CHUNK_CHARS) return

        const acknowledgedChars = pendingAckChars
        pendingAckChars = 0
        try {
          dependencies.bridge.ackData(identity, acknowledgedChars)
        } catch (error) {
          report(dependencies, target, 'ackData', error)
        }
      })
    } catch (error) {
      handleError('write', error)
      return
    }

    if (now() - Math.max(lastInputAt, lastResizeAt) >= OUTPUT_ACTIVITY_INPUT_GRACE_MS) {
      try {
        dependencies.onOutput?.(target)
      } catch (error) {
        handleError('output', error)
      }
    }

    if (currentViewOptions.notificationsMuted) return
    try {
      if (isAttended()) dependencies.onClearActivity(target)
      else dependencies.onActivity(target)
    } catch (error) {
      handleError('activity', error)
    }
  }

  /** True while the user is looking at this terminal in the focused window. */
  const isAttended = (): boolean => isElementFocused(terminal.textarea)
    || (currentViewOptions.visible && isAgentRowFocusedForTile(target.tileId) && document.hasFocus())

  const acknowledgeAgentAlert = async (): Promise<void> => {
    const identity = currentIdentity
    if (!identity || disposed) return

    try {
      await Promise.resolve(dependencies.bridge.acknowledgeAgentAlert(identity))
    } catch (error) {
      if (isCurrentIdentity(identity)) handleError('acknowledgeAgentAlert', error)
    }
  }

  const handleTerminalFocus = (identity: TerminalSessionIdentity): void => {
    if (!isCurrentIdentity(identity)) return
    try {
      dependencies.onClearActivity(target)
    } catch (error) {
      handleError('clearActivity', error)
    }
    void acknowledgeAgentAlert()
  }

  // Reading mode: fits the terminal to at most `maxColumns` and centers that
  // column. xterm's fit addon only measures the host, so the clamp lives here,
  // between the fit scheduler and the addon.
  let readingColumnShown = false
  let readingColumnWidthPx: number | null = null
  let reportedColumnInset: ReadingColumnInset = { left: 0, right: 0 }

  const showReadingColumn = (widthPx: number | null): void => {
    const active = currentViewOptions.maxColumns !== undefined
    if (!active && !readingColumnShown) return
    readingColumnShown = active
    readingColumnWidthPx = active ? widthPx : null
    const inset = setRuntimeReadingColumn(runtimeRoot, readingColumnWidthPx, currentViewOptions)

    if (inset.left === reportedColumnInset.left && inset.right === reportedColumnInset.right) return
    reportedColumnInset = inset
    currentViewOptions.onColumnInsetChange?.(inset)
  }

  const fitAddon: FitAddonLike = {
    proposeDimensions: () => {
      const proposed = xtermFitAddon.proposeDimensions()
      const maxColumns = currentViewOptions.maxColumns
      if (!proposed || maxColumns === undefined) return proposed
      return { cols: Math.min(proposed.cols, maxColumns), rows: proposed.rows }
    },
    fit: () => {
      const maxColumns = currentViewOptions.maxColumns
      const proposed = maxColumns === undefined || !terminal.resize ? undefined : xtermFitAddon.proposeDimensions()
      if (maxColumns === undefined || !proposed || !terminal.resize) {
        xtermFitAddon.fit()
        showReadingColumn(null)
        return
      }

      const cols = Math.min(proposed.cols, maxColumns)
      if (cols !== terminal.cols || proposed.rows !== terminal.rows) terminal.resize(cols, proposed.rows)

      // The column is the host minus the whole columns that do not fit, so
      // the scrollbar and padding stay inside it at any font size. Measured
      // after the resize, when the screen matches the current cols.
      const cellWidth = measureCellWidth(runtimeRoot, terminal.cols)
      const hostWidth = runtimeRoot.clientWidth
      const hiddenColumns = proposed.cols - maxColumns
      const columnWidth = hiddenColumns > 0 && cellWidth !== null && hostWidth > 0
        ? hostWidth - hiddenColumns * cellWidth
        : null
      showReadingColumn(columnWidth)
    },
  }

  const applyChangedViewOptions = (previous: TerminalRuntimeViewOptions, next: TerminalRuntimeViewOptions): void => {
    if (previous.fontSize !== next.fontSize) terminal.options.fontSize = next.fontSize
    if (previous.fontFamily !== next.fontFamily) terminal.options.fontFamily = next.fontFamily
    if (previous.themeId !== next.themeId || previous.translucent !== next.translucent) {
      terminal.options.theme = getXtermTheme(next.themeId, next.translucent === true)
    }
    if (previous.edgeToEdge !== next.edgeToEdge) setRuntimeRootPadding(runtimeRoot, next.edgeToEdge)
    if (previous.maxColumns !== next.maxColumns
      || (next.maxColumns !== undefined && (previous.themeId !== next.themeId || previous.translucent !== next.translucent))) {
      showReadingColumn(readingColumnWidthPx)
    }
  }

  const hasVisualChange = (previous: TerminalRuntimeViewOptions, next: TerminalRuntimeViewOptions): boolean => (
    previous.fontSize !== next.fontSize
    || previous.fontFamily !== next.fontFamily
    || previous.themeId !== next.themeId
    || previous.translucent !== next.translucent
    || previous.edgeToEdge !== next.edgeToEdge
    || previous.maxColumns !== next.maxColumns
  )

  const markVisualChangeIfHidden = (previous: TerminalRuntimeViewOptions, next: TerminalRuntimeViewOptions): void => {
    if (!hasVisualChange(previous, next)) return
    if (!next.visible || !currentHost || disposed) pendingVisualRefresh = true
  }

  const focusIfAutoFocus = (): void => {
    if (!currentHost || !currentViewOptions.visible || !currentViewOptions.autoFocus) return
    if (isAgentListFocused()) {
      // The user is moving through the agent list: the session counts as seen, but the list keeps the focus.
      if (currentIdentity && document.hasFocus() && isAgentRowFocusedForTile(target.tileId)) handleTerminalFocus(currentIdentity)
      return
    }
    focus()
  }

  const refreshTerminal = (): void => {
    if (!currentViewOptions.visible || !currentHost || disposed) return
    const lastRow = terminal.rows - 1
    if (lastRow < 0) return

    try {
      terminal.refresh(0, lastRow)
    } catch (error) {
      handleError('refresh', error)
    }
  }

  const requestFit = (): void => {
    if (disposed || !replayComplete || !fitDirty || !currentViewOptions.visible || !currentHost) return
    if (currentHost.isConnected === false) return

    const identity = currentIdentity
    const host = currentHost
    if (!identity) return

    try {
      let resizePromise: Promise<boolean> | null = null
      let requestGeneration = resizeGeneration
      fitScheduler.requestFit(
        fitAddon,
        (cols, rows) => {
          if (!isCurrentIdentity(identity)) return
          if (!currentViewOptions.visible || currentHost !== host || !replayComplete) return
          if (processExited) return

          resizeGeneration += 1
          requestGeneration = resizeGeneration
          pendingGeometricPaint = true
          lastResizeAt = now()
          const runResize = (): Promise<boolean> => Promise.resolve()
            .then(() => dependencies.bridge.resize(identity, cols, rows))
            .then(
              () => true,
              (error: unknown) => {
                if (isCurrentIdentity(identity) && !processExited) handleError('resize', error)
                try {
                  fitScheduler.notifyResizeFailure?.({ cols, rows })
                } catch {
                  // Invalidation is best-effort; next observer retry still converges.
                }
                if (!disposed && isCurrentIdentity(identity)) fitDirty = true
                return false
              },
            )
          const previousFlight = inFlightResize
          const chained = previousFlight ? previousFlight.then(runResize, runResize) : runResize()
          resizePromise = chained
          inFlightResize = chained
          void chained.then(() => {
            if (inFlightResize === chained) inFlightResize = null
          })
        },
        (result) => {
          if (!isCurrentIdentity(identity)) return
          if (!currentViewOptions.visible || currentHost !== host || !replayComplete) return

          if (result === 'unmeasurable') {
            fitDirty = true
            return
          }

          if (result === 'fitted') {
            fitDirty = false
            forceRefresh = false
            const shouldFocus = pendingFocusAfterFit
            pendingFocusAfterFit = false
            const awaited = resizePromise
            const awaitedGeneration = requestGeneration
            if (!awaited) {
              refreshTerminal()
              didFirstPaint = true
              pendingGeometricPaint = false
              pendingVisualRefresh = false
              if (shouldFocus) focusIfAutoFocus()
              return
            }
            void awaited.then((ok) => {
              if (!isCurrentIdentity(identity)) return
              if (disposed) return
              if (!currentViewOptions.visible || currentHost !== host || !replayComplete) return
              if (host.isConnected === false) return
              if (awaitedGeneration !== resizeGeneration) {
                if (shouldFocus && !disposed && isCurrentIdentity(identity)) pendingFocusAfterFit = true
                return
              }
              if (!ok) {
                if (shouldFocus && !disposed && isCurrentIdentity(identity)) pendingFocusAfterFit = true
                return
              }
              refreshTerminal()
              didFirstPaint = true
              pendingGeometricPaint = false
              pendingVisualRefresh = false
              const effectiveFocus = shouldFocus || pendingFocusAfterFit
              pendingFocusAfterFit = false
              if (effectiveFocus) focusIfAutoFocus()
            })
            return
          }

          fitDirty = false
          const shouldFocus = pendingFocusAfterFit
          pendingFocusAfterFit = false
          const capturedGeneration = resizeGeneration
          const needsRefresh = forceRefresh || pendingVisualRefresh || !didFirstPaint || pendingGeometricPaint
          if (!needsRefresh) {
            if (!shouldFocus) return
            const flight = inFlightResize
            if (!flight) {
              focusIfAutoFocus()
              return
            }
            void flight.then((ok) => {
              if (!isCurrentIdentity(identity)) return
              if (disposed) return
              if (!currentViewOptions.visible || currentHost !== host || !replayComplete) return
              if (host.isConnected === false) return
              if (capturedGeneration !== resizeGeneration) {
                if (!disposed && isCurrentIdentity(identity)) pendingFocusAfterFit = true
                return
              }
              if (!ok) {
                if (!disposed && isCurrentIdentity(identity)) pendingFocusAfterFit = true
                return
              }
              focusIfAutoFocus()
            })
            return
          }
          const flightForRefresh = inFlightResize
          if (!flightForRefresh) {
            refreshTerminal()
            didFirstPaint = true
            forceRefresh = false
            pendingVisualRefresh = false
            pendingGeometricPaint = false
            if (shouldFocus) focusIfAutoFocus()
            return
          }
          void flightForRefresh.then((ok) => {
            if (!isCurrentIdentity(identity)) return
            if (disposed) return
            if (!currentViewOptions.visible || currentHost !== host || !replayComplete) return
            if (host.isConnected === false) return
            if (capturedGeneration !== resizeGeneration) {
              if (shouldFocus && !disposed && isCurrentIdentity(identity)) pendingFocusAfterFit = true
              return
            }
            if (!ok) {
              if (shouldFocus && !disposed && isCurrentIdentity(identity)) pendingFocusAfterFit = true
              return
            }
            refreshTerminal()
            didFirstPaint = true
            forceRefresh = false
            pendingVisualRefresh = false
            pendingGeometricPaint = false
            const effectiveFocus = shouldFocus || pendingFocusAfterFit
            pendingFocusAfterFit = false
            if (effectiveFocus) focusIfAutoFocus()
          })
        },
        () => {
          try {
            if (!Number.isFinite(terminal.cols) || !Number.isFinite(terminal.rows)) return null
            const cols = Math.floor(terminal.cols)
            const rows = Math.floor(terminal.rows)
            if (cols <= 0 || rows <= 0) return null
            return { cols, rows }
          } catch {
            return null
          }
        },
      )
    } catch (error) {
      handleError('fit', error)
    }
  }

  const retryAfterFonts = (): void => {
    const generation = fontWaitGeneration + 1
    fontWaitGeneration = generation
    void Promise.resolve()
      .then(() => dependencies.whenFontsReady())
      .then(
        () => {
          if (disposed || generation !== fontWaitGeneration) return
          requestFit()
        },
        (error: unknown) => {
          if (disposed || generation !== fontWaitGeneration) return
          handleError('fonts', error)
        },
      )
  }

  const disconnectObserver = (): void => {
    try {
      resizeObserver?.disconnect()
    } catch {
      // Observer disconnect must not break view updates.
    }
    resizeObserver = null
    observedHost = null
  }

  const connectObserver = (host: HTMLElement): void => {
    if (resizeObserver && observedHost === host) return
    disconnectObserver()
    if (!currentViewOptions.visible || disposed) return

    try {
      const observer = dependencies.createResizeObserver(() => {
        if (disposed || !currentViewOptions.visible || currentHost !== host) return
        fitDirty = true
        requestFit()
      })
      observer.observe(host)
      resizeObserver = observer
      observedHost = host
    } catch (error) {
      handleError('observe', error)
      resizeObserver = null
      observedHost = null
    }
  }

  const removeRuntimeRoot = (): void => {
    try {
      if (runtimeRoot.parentElement) runtimeRoot.parentElement.removeChild(runtimeRoot)
      else runtimeRoot.remove?.()
    } catch (error) {
      report(dependencies, target, 'removeRoot', error)
    }
  }

  const focus = (): void => {
    if (disposed) return
    try {
      currentViewOptions.onFocus()
    } catch (error) {
      handleError('focus', error)
    }
    try {
      terminal.focus()
    } catch (error) {
      handleError('focus', error)
    }
  }

  const setReconnecting = (reconnecting: boolean): void => {
    if (disposed) return
    updateSnapshot({ reconnecting })
  }

  const hasSelection = (): boolean => {
    if (disposed) return false
    try {
      return terminal.hasSelection()
    } catch (error) {
      handleError('hasSelection', error)
      return false
    }
  }

  const getSelection = (): string => {
    if (disposed) return ''
    try {
      return terminal.getSelection()
    } catch (error) {
      handleError('getSelection', error)
      return ''
    }
  }

  const selectAll = (): void => {
    if (disposed) return
    try {
      terminal.selectAll()
    } catch (error) {
      handleError('selectAll', error)
    }
  }

  const paste = (data: string): void => {
    if (disposed) return
    try {
      terminal.paste(data)
    } catch (error) {
      handleError('paste', error)
    }
  }

  const runSearch = (
    direction: 'findNext' | 'findPrevious',
    term: string,
    options: TerminalSearchOptions,
  ): boolean => {
    if (disposed || !searchAddon) return false
    try {
      // Read the theme at call time so highlights follow theme changes.
      return searchAddon[direction](term, {
        ...options,
        decorations: getTerminalSearchDecorations(currentViewOptions.themeId),
      })
    } catch (error) {
      // An incomplete regex while typing is an expected miss. Search never
      // raises the tile error banner.
      if (!options.regex) report(dependencies, target, direction, error)
      return false
    }
  }

  const clearSearch = (): void => {
    if (disposed || !searchAddon) return
    try {
      searchAddon.clearDecorations()
    } catch (error) {
      report(dependencies, target, 'clearSearch', error)
    }
  }

  const openBrowserTile = (url: string): void => {
    if (disposed || !currentViewOptions.onOpenBrowserTile) return
    try {
      currentViewOptions.onOpenBrowserTile(url)
    } catch (error) {
      handleError('openBrowserTile', error)
    }
  }

  const openFileTile = (
    relativePath: string,
    options?: FileTileOpenOptions,
  ): void | Promise<void> => {
    if (disposed || !currentViewOptions.onOpenFileTile) return
    try {
      const result = currentViewOptions.onOpenFileTile(relativePath, options)
      if (!result || typeof (result as Promise<void>).then !== 'function') return
      return Promise.resolve(result).catch((error: unknown) => {
        if (!disposed) handleError('openFileTile', error)
      })
    } catch (error) {
      handleError('openFileTile', error)
    }
  }

  const park = (parkingRoot?: HTMLElement | null): void => {
    if (disposed) return

    currentViewOptions = { ...currentViewOptions, visible: false, autoFocus: false }
    currentHost = null
    fitDirty = true
    forceRefresh = false
    pendingFocusAfterFit = false
    fontWaitGeneration += 1
    disconnectObserver()
    fitScheduler.cancelPending()

    const root = parkingRoot === undefined ? dependencies.getParkingRoot() : parkingRoot
    if (!root) {
      removeRuntimeRoot()
      return
    }

    if (root.isConnected === false) {
      report(dependencies, target, 'park', new Error('Terminal parking root is not connected'))
      removeRuntimeRoot()
      return
    }

    try {
      root.appendChild(runtimeRoot)
    } catch (error) {
      report(dependencies, target, 'park', error)
      removeRuntimeRoot()
    }
  }

  const attachNewHost = (host: HTMLElement, next: TerminalRuntimeViewOptions, previous: TerminalRuntimeViewOptions): void => {
    fitScheduler.cancelPending()
    disconnectObserver()
    currentHost = host
    currentViewOptions = next
    fitDirty = true
    forceRefresh = false
    pendingFocusAfterFit = next.visible === true && next.autoFocus === true
    fontWaitGeneration += 1

    try {
      host.replaceChildren(runtimeRoot)
    } catch (error) {
      currentHost = null
      report(dependencies, target, 'attachHost', error)
      park()
      return
    }

    // Apply mutable options after the root is in the host. The pending
    // attach focus is consumed once after the fit/repaint completion, so an
    // early focus cannot reach the PTY before the viewport is stable.
    // Same-geometry attach must not force a full repaint: fitted still
    // repaints once, unchanged with forceRefresh false does not, unless a
    // visual change while parked still needs one paint.
    const visualChangedOnAttach = hasVisualChange(previous, next)
    applyChangedViewOptions(previous, next)
    connectObserver(host)
    if (!currentViewOptions.visible) {
      pendingFocusAfterFit = false
      if (visualChangedOnAttach) pendingVisualRefresh = true
      return
    }

    forceRefresh = visualChangedOnAttach || pendingVisualRefresh
    retryAfterFonts()
    requestFit()
  }

  const applySameHostViewUpdate = (next: TerminalRuntimeViewOptions): void => {
    const previous = currentViewOptions
    const host = currentHost
    if (!host) return

    if (previous.visible && !next.visible) {
      const visualChangedOnHide = hasVisualChange(previous, next)
      currentViewOptions = next
      applyChangedViewOptions(previous, next)
      fitScheduler.cancelPending()
      disconnectObserver()
      fitDirty = true
      forceRefresh = false
      pendingFocusAfterFit = false
      if (visualChangedOnHide) pendingVisualRefresh = true
      fontWaitGeneration += 1
      return
    }

    if (!previous.visible && next.visible) {
      const visualChangedOnShow = hasVisualChange(previous, next)
      currentViewOptions = next
      applyChangedViewOptions(previous, next)
      connectObserver(host)
      pendingFocusAfterFit = next.visible === true && next.autoFocus === true
      fitDirty = true
      forceRefresh = visualChangedOnShow || pendingVisualRefresh
      retryAfterFonts()
      requestFit()
      return
    }

    const fontChanged = previous.fontSize !== next.fontSize || previous.fontFamily !== next.fontFamily
    const layoutChanged = previous.edgeToEdge !== next.edgeToEdge || previous.maxColumns !== next.maxColumns
    const themeChanged = previous.themeId !== next.themeId || previous.translucent !== next.translucent
    const autoFocusGained = next.autoFocus && !previous.autoFocus
    currentViewOptions = next
    applyChangedViewOptions(previous, next)

    if (fontChanged || layoutChanged) {
      connectObserver(host)
      if (!next.visible) {
        fitDirty = true
        forceRefresh = false
        pendingFocusAfterFit = false
        pendingVisualRefresh = true
        fitScheduler.cancelPending()
        return
      }
      pendingFocusAfterFit = next.autoFocus === true
      fitDirty = true
      forceRefresh = true
      retryAfterFonts()
      requestFit()
      return
    }

    if (themeChanged) {
      if (next.visible) {
        refreshTerminal()
        didFirstPaint = true
        pendingVisualRefresh = false
      } else {
        pendingVisualRefresh = true
      }
      if (autoFocusGained) focusIfAutoFocus()
      return
    }

    if (autoFocusGained) focusIfAutoFocus()
  }

  const attachHost = (host: HTMLElement | null, nextOptions?: TerminalRuntimeViewOptions): void => {
    if (disposed) return

    const next = mergeViewOptions(currentViewOptions, nextOptions)
    if (!host) {
      const previous = currentViewOptions
      const visualChangedOnPark = hasVisualChange(previous, next)
      currentViewOptions = next
      applyChangedViewOptions(previous, next)
      if (visualChangedOnPark) pendingVisualRefresh = true
      park()
      return
    }

    if (host === currentHost && runtimeRoot.parentElement === host) {
      applySameHostViewUpdate(next)
      return
    }

    attachNewHost(host, next, currentViewOptions)
  }

  const updateView = (nextOptions: TerminalRuntimeViewOptions): void => {
    if (disposed) return
    const next = mergeViewOptions(currentViewOptions, nextOptions)
    if (currentHost && runtimeRoot.parentElement === currentHost) {
      applySameHostViewUpdate(next)
      return
    }
    if (currentHost) {
      attachNewHost(currentHost, next, currentViewOptions)
      return
    }

    const previousNoHost = currentViewOptions
    currentViewOptions = next
    applyChangedViewOptions(previousNoHost, next)
    markVisualChangeIfHidden(previousNoHost, next)
    if (!currentViewOptions.visible) fitScheduler.cancelPending()
    else requestFit()
  }

  const dispose = (destroyPty: boolean): Promise<void> => {
    if (disposePromise) return disposePromise

    const identity = currentIdentity
    disposed = true
    currentIdentity = null
    pendingAckChars = 0
    currentHost = null
    currentViewOptions = { ...currentViewOptions, visible: false, autoFocus: false }
    fontWaitGeneration += 1
    fitScheduler.cancelPending()
    disconnectObserver()
    forceRefresh = false
    pendingFocusAfterFit = false
    pendingVisualRefresh = false
    pendingGeometricPaint = false
    inFlightResize = null
    resizeGeneration = 0
    fitDirty = false
    replayController?.dispose()
    replayController = null

    for (const disposable of dataDisposers.splice(0)) disposeListener(disposable)
    listeners.clear()
    searchResultListeners.clear()
    searchRequestListeners.clear()

    try {
      terminal.dispose()
    } catch (error) {
      report(dependencies, target, 'disposeTerminal', error)
    }
    removeRuntimeRoot()

    disposePromise = (async () => {
      if (!identity) return
      try {
        if (destroyPty) await dependencies.bridge.destroy(identity)
        else await dependencies.bridge.detach(identity)
      } catch (error) {
        report(dependencies, target, destroyPty ? 'destroy' : 'detach', error)
      }
    })()

    return disposePromise
  }

  const runtime: TerminalRuntime = {
    target,
    terminal,
    runtimeRoot,
    ...(created.agentSessionId !== undefined ? { agentSessionId: created.agentSessionId } : {}),
    startReplay: (result) => {
      if (disposed || replayStarted || !replayController) return
      replayStarted = true
      replayController.replay({
        buffer: sanitizeTerminalReplayBuffer(result.buffer),
        exitEvent: result.exitEvent,
      })
    },
    attachHost,
    updateView,
    focus,
    hasSelection,
    getSelection,
    selectAll,
    paste,
    findNext: (term, options) => runSearch('findNext', term, options),
    findPrevious: (term, options) => runSearch('findPrevious', term, options),
    clearSearch,
    subscribeSearchResults: (listener) => {
      searchResultListeners.add(listener)
      return () => searchResultListeners.delete(listener)
    },
    requestSearch: () => {
      if (disposed) return
      for (const listener of [...searchRequestListeners]) listener()
    },
    subscribeSearchRequests: (listener) => {
      searchRequestListeners.add(listener)
      return () => searchRequestListeners.delete(listener)
    },
    setReconnecting,
    acknowledgeAgentAlert,
    openBrowserTile,
    openFileTile,
    clearError,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => snapshot,
    park,
    dispose,
  }

  const identity = created.identity
  replayController = createTerminalReplayController({
    isCurrent: () => isCurrentIdentity(identity),
    write: (data, callback) => {
      if (!isCurrentIdentity(identity)) return
      try {
        terminal.write(data, callback)
      } catch (error) {
        handleError('replay', error)
      }
    },
    onData: (data) => processOutput(identity, data),
    onExit: (event) => {
      if (!isCurrentIdentity(identity)) return
      processExited = true
      updateSnapshot({ exitEvent: event, reconnecting: false })
    },
    onReplayComplete: () => {
      if (!isCurrentIdentity(identity)) return
      replayComplete = true
      fitDirty = true
      updateSnapshot({ preparing: false })
      requestFit()
    },
  })

  if (terminal.onData) {
    dataDisposers.push(terminal.onData((data) => writeInput(identity, data)))
  }

  try {
    dataDisposers.push(dependencies.bridge.onData(identity, replayController.onData))
  } catch (error) {
    handleError('onData', error)
  }

  try {
    dataDisposers.push(dependencies.bridge.onExit(identity, replayController.onExit))
  } catch (error) {
    handleError('onExit', error)
  }

  if (terminal.onTitleChange) {
    dataDisposers.push(terminal.onTitleChange((title) => {
      if (!isCurrentIdentity(identity)) return
      updateSnapshot({ title })
      try {
        dependencies.onTitle(target, title)
      } catch (error) {
        handleError('title', error)
      }
    }))
  }

  const textarea = terminal.textarea
  if (textarea) {
    const focusListener = () => handleTerminalFocus(identity)
    try {
      textarea.addEventListener('focus', focusListener)
      dataDisposers.push(() => textarea.removeEventListener('focus', focusListener))
    } catch (error) {
      report(dependencies, target, 'focusListener', error)
    }
  }

  if (searchAddon) {
    try {
      dataDisposers.push(searchAddon.onDidChangeResults((results) => {
        for (const listener of [...searchResultListeners]) listener(results)
      }))
    } catch (error) {
      report(dependencies, target, 'onDidChangeResults', error)
    }
  }

  if (dependencies.bridge.onAgentAlert) {
    try {
      dataDisposers.push(dependencies.bridge.onAgentAlert(target.tileId, (alert) => {
        // The main process handles agent alerts. One that arrives while the
        // user is already looking at this terminal gets no focus event, so it
        // is acknowledged here. Identity-scoped so an obsolete runtime cannot
        // acknowledge it.
        if (!alert || !isCurrentIdentity(identity)) return
        try {
          if (isAttended()) void acknowledgeAgentAlert()
        } catch (error) {
          handleError('agentAlert', error)
        }
      }))
    } catch (error) {
      report(dependencies, target, 'onAgentAlert', error)
    }
  }

  return runtime
}

export async function createTerminalRuntime(
  options: TerminalRuntimeCreateOptions,
): Promise<TerminalRuntime>
export async function createTerminalRuntime(
  options: TerminalRuntimeFlatCreateOptions,
): Promise<TerminalRuntime>
export async function createTerminalRuntime(
  target: TerminalSessionTarget,
  createOptions: TerminalCreateOptions,
  dependencies: TerminalRuntimeDependencies,
  viewOptions?: TerminalRuntimeViewOptions,
): Promise<TerminalRuntime>
export async function createTerminalRuntime(
  inputOrTarget: TerminalRuntimeCreateOptions | TerminalRuntimeFlatCreateOptions | TerminalSessionTarget,
  positionalCreateOptions?: TerminalCreateOptions,
  positionalDependencies?: TerminalRuntimeDependencies,
  positionalViewOptions?: TerminalRuntimeViewOptions,
): Promise<TerminalRuntime> {
  const factoryInput = typeof positionalCreateOptions === 'undefined'
    ? normalizeFactoryInput(inputOrTarget as TerminalRuntimeCreateOptions | TerminalRuntimeFlatCreateOptions)
    : {
        target: inputOrTarget as TerminalSessionTarget,
        createOptions: positionalCreateOptions,
        dependencies: positionalDependencies!,
        viewOptions: positionalViewOptions,
      }
  const {
    target,
    createOptions,
    dependencies,
  } = factoryInput
  const initialViewOptions = { ...DEFAULT_VIEW_OPTIONS, ...factoryInput.viewOptions }

  let created: TerminalCreateResult
  try {
    created = await dependencies.bridge.create(target, createOptions)
  } catch (error) {
    report(dependencies, target, 'create', error)
    throw error
  }

  const expectedIdentity: TerminalSessionIdentity = {
    ...target,
    generation: created.identity.generation,
  }
  if (!sameTerminalSessionIdentity(created.identity, expectedIdentity)) {
    const error = new Error('Terminal create returned an inconsistent session identity')
    try {
      // The returned identity is not verified for this target. Detach the
      // renderer boundary without risking an unrelated durable session.
      await dependencies.bridge.detach(created.identity)
    } catch (cleanupError) {
      report(dependencies, target, 'detach', cleanupError)
    }
    report(dependencies, target, 'create', error)
    throw error
  }

  let runtimeRoot: HTMLDivElement | null = null
  let terminal: TerminalLike | null = null
  let runtime: TerminalRuntime | null = null
  let failedOperation = 'runtime'

  try {
    runtimeRoot = dependencies.createElement()
    terminal = dependencies.createTerminal({
      cols: created.cols,
      rows: created.rows,
    })
    const fitAddon = dependencies.createFitAddon()
    terminal.loadAddon(fitAddon)
    const searchAddon = dependencies.createSearchAddon?.() ?? null
    if (searchAddon) terminal.loadAddon(searchAddon)
    terminal.open(runtimeRoot)
    applyTerminalOptions(runtimeRoot, terminal, initialViewOptions)

    runtime = createRuntime(
      target,
      dependencies,
      initialViewOptions,
      created,
      terminal,
      fitAddon,
      searchAddon,
      runtimeRoot,
    )

    failedOperation = 'attach'
    let attached: TerminalCreateResult
    attached = await dependencies.bridge.attach(created.identity)

    if (!sameTerminalSessionIdentity(attached.identity, created.identity)) {
      const error = new Error('Terminal attach returned an inconsistent session identity')
      await runtime.dispose(false)
      throw error
    }

    // The runtime starts replay only after renderer delivery is attached.
    // `createRuntime` registered all listeners before this bridge call.
    failedOperation = 'replay'
    runtime.startReplay(attached)
    return runtime
  } catch (error) {
    if (runtime) {
      await runtime.dispose(false)
    } else {
      if (terminal) {
        try {
          terminal.dispose()
        } catch {
          // Preserve the original startup error.
        }
      }
      try {
        await dependencies.bridge.detach(created.identity)
      } catch (cleanupError) {
        report(dependencies, target, 'detach', cleanupError)
      }
    }
    try {
      if (runtimeRoot) {
        if (runtimeRoot.parentElement) runtimeRoot.parentElement.removeChild(runtimeRoot)
        else runtimeRoot.remove?.()
      }
    } catch {
      // Preserve the original startup error.
    }
    report(dependencies, target, failedOperation, error)
    throw error
  }
}
