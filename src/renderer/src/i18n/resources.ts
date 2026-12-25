import type { SupportedLanguage } from './language'

type TranslationResources = {
  common: {
    add: string
    apply: string
    back: string
    cancel: string
    close: string
    confirm: string
    continue: string
    create: string
    delete: string
    edit: string
    error: string
    loading: string
    name: string
    none: string
    open: string
    refresh: string
    remove: string
    save: string
    search: string
    settings: string
    tileCount_one: string
    tileCount_other: string
  }
  app: {
    welcome: string
    activeSurfaces: string
    createFirstWorkspace: string
    emptyWorkspace: string
    firstWorkspaceSetup: string
    newWorkspace: string
    openFolder: string
    manageWorkspaces: string
    crashTitle: string
    crashDescription: string
    crashDetails: string
    crashCopy: string
    crashReload: string
  }
  sidebar: {
    workspaces: string
    workspaceCount_one: string
    workspaceCount_other: string
    emptyWorkspaces: string
    workspaceActions: string
    collapse: string
    open: string
    home: string
    noActiveWorkspaces: string
  }
  workspaceSwitcher: {
    label: string
    allWorkspaces: string
    waitingElsewhere_one: string
    waitingElsewhere_other: string
    failedElsewhere_one: string
    failedElsewhere_other: string
  }
  workspaceHome: {
    title: string
    subtitle: string
    newProject: string
    newProjectDescription: string
    searchPlaceholder: string
    noResults: string
    active: string
    lastUsedMinute_one: string
    lastUsedMinute_other: string
    lastUsedHour_one: string
    lastUsedHour_other: string
    lastUsedDay_one: string
    lastUsedDay_other: string
    lastUsedWeek_one: string
    lastUsedWeek_other: string
  }
  workspaceAgents: {
    statusWaiting: string
    statusReady: string
    statusFailed: string
    statusWorking: string
    actions: string
    pin: string
    unpin: string
    waitingCount_one: string
    waitingCount_other: string
    failedCount_one: string
    failedCount_other: string
    readyCount_one: string
    readyCount_other: string
    workingCount_one: string
    workingCount_other: string
  }
  activity: {
    activity: string
    openWorkspace: string
    goToTerminal: string
    emptyTitle: string
    emptyMessage: string
    terminals_one: string
    terminals_other: string
    workingCount: string
    noAgentsRunning: string
    statusActive: string
    statusUnread: string
    statusIdle: string
    agents: string
    windowFiveHour: string
    windowWeekly: string
    tokensToday: string
    sessionsToday: string
    topModel: string
    credits: string
    limitReached: string
    recentSessions: string
    noUsageData: string
    noTodayData: string
    noData: string
    projection: string
    beforeReset: string
    atReset: string
    hourlyTokens: string
    linesAdded: string
    linesRemoved: string
    showDetails: string
    hideDetails: string
    noCredits: string
    unlimitedCredits: string
    no: string
    context: string
    token: { cacheRead: string; cacheWrite: string; input: string; output: string; cached: string; reasoning: string }
    noAgentsEnabled: string
    enableAgentsHint: string
    all: string
    updatedAt: string
    indexing: string
    workspaces: string
    totalTokens: string
    sessionsSub: string
    inputOutput: string
    noCache: string
    cacheHit: string
    sessions: string
    withoutSubagents: string
    lines: string
    claudeOnly: string
    topWorkspace: string
    workspaceTokens: string
    tokensPerHour: string
    tokensPerDay: string
    planLimits: string
    byWorkspace: string
    byModel: string
    tokenMix: string
    period: { today: string; '7d': string; '30d': string }
    noPeriodData: string
    agentFilter: string
    periodFilter: string
    cacheReadAmount: string
    requests: string
    requestsSub: string
    requestsValue: string
    byAgent: string
  }
  scripts: {
    title: string
    packageJson: string
    customCommands: string
    moreScripts: string
    editCommands: string
    addCommand: string
    otherProcesses: string
    running: string
    exited: string
    exitCode: string
    noPackageScripts: string
    commandPlaceholder: string
    commandInputLabel: string
    recentCommands: string
    dismissCommand: string
    saveCommand: string
    runScript: string
    stopScript: string
    showOutput: string
    hideOutput: string
    output: string
    restart: string
    closeOutput: string
    outputUnavailable: string
    runFailed: string
    stopFailed: string
    saveFailed: string
  }
  terminalActivity: {
    'needs-input': string
    working: string
    unread: string
    output: string
    done: string
    error: string
    idle: string
    exited: string
    summary: string
  }
  agents: {
    title: string
    unconfigured: string
    configureWorkspace: string
    running: string
    noRunning: string
    history: string
    loadHistory: string
    refreshHistory: string
    searchPlaceholder: string
    idleHistory: string
    loadingHistory: string
    historyError: string
    noHistory: string
    noSearchResults: string
    previousPage: string
    nextPage: string
    historyPage: string
    resumeInTile: string
    resumeInAgentsView: string
    viewConversation: string
    conversationTitle: string
    loadingConversation: string
    conversationError: string
    conversationNotFound: string
    conversationEmpty: string
    loadEarlier: string
    entries: string
    truncatedEntry: string
    closeConversation: string
    you: string
    agent: string
    claude: string
    codex: string
    resumeError: string
    unknownTitle: string
    unknownDate: string
    cwdUnavailable: string
    model: string
    messages: string
    started: string
    lastActivity: string
  }
  agentsView: {
    title: string
    worktreeKeptTitle: string
    worktreeKeptMessage: string
    worktreePathUnavailable: string
    closeSessionErrorTitle: string
    closeActiveSessionTitle: string
    closeWorkingSessionMessage: string
    closeNeedsInputSessionMessage: string
    emptyTitle: string
    emptyDescription: string
    newAgentSession: string
    agentSession: string
    unknownTitle: string
    closeSession: string
    maximizeSession: string
    temporaryBadgeTitle: string
    pinSession: string
    pinSessionWorktreeDisabled: string
    pinSessionTitle: string
    pinSessionMessage: string
    pinSessionConfirm: string
    pinSessionErrorTitle: string
    statusWorking: string
    statusNeedsInput: string
    statusDone: string
    statusExited: string
    exitedMessage: string
    provider: string
    claude: string
    codex: string
    workspace: string
    unnamedWorkspace: string
    noUsableWorkspace: string
    closeDialog: string
    prompt: string
    promptPlaceholder: string
    bot: string
    noBot: string
    providerSetByBot: string
    botPromptPlaceholder: string
    removePromptImage: string
    promptImageAlt: string
    promptImageAttachError: string
    promptImageLimit: string
    promptImageTooLarge: string
    promptTooLong: string
    promptInvalidCharacters: string
    worktree: string
    worktreeDescription: string
    worktreeNone: string
    worktreeSearch: string
    worktreeWorkspaceFolder: string
    worktreeNew: string
    worktreeNewDescription: string
    worktreeNewCount_one: string
    worktreeNewCount_other: string
    worktreeModules_one: string
    worktreeModules_other: string
    worktreeExisting: string
    worktreeLoading: string
    worktreeLoadError: string
    worktreeNoneFound: string
    worktreeNoMatches: string
    worktreeCreatedByYira: string
    worktreeNoSharedFolder: string
    worktreeDetached: string
    worktreeMissing: string
    worktreeClean: string
    worktreeChanges_one: string
    worktreeChanges_other: string
    worktreeSessions_one: string
    worktreeSessions_other: string
    worktreeSummaryNew: string
    worktreeName: string
    worktreeNamePlaceholder: string
    worktreeNameInvalid: string
    worktreeSummaryNewNamed: string
    worktreeSummaryNewEmpty: string
    worktreeSummaryExisting: string
    worktreeKeptSharedMessage: string
    createSession: string
    creatingSession: string
    shortcutLabel: string
  }
  commandPalette: {
    title: string
    placeholder: string
    actionsPlaceholder: string
    newSession: string
    newSessionWithPrompt: string
    lastUsed: string
    current: string
    sectionAttention: string
    sectionRecent: string
    sectionActive: string
    sectionSessions: string
    sectionWorkspaces: string
    sectionActions: string
    sectionFiles: string
    showMore: string
    noResults: string
    footerMove: string
    footerOpen: string
    footerSplit: string
    footerActions: string
    footerClose: string
    footerRun: string
    footerBack: string
    prefixActions: string
    prefixSessions: string
    prefixWorkspaces: string
    prefixFiles: string
    providerClaude: string
    providerCodex: string
    dialogLabel: string
    back: string
    sessionOpen: string
    sessionOpenSplit: string
    sessionPin: string
    sessionCopyBranch: string
    sessionClose: string
    actionViewFocus: string
    actionViewSplit: string
    actionViewGrid: string
    actionViewCanvas: string
    actionOpenHome: string
    actionNewTerminal: string
    actionNewAgentTile: string
    actionNewNote: string
    actionNewBrowser: string
    actionToggleSidebar: string
    actionToggleWorkspacePanel: string
    actionOpenSettings: string
    actionRunScript: string
  }
  agentAlert: {
    completed: string
    failed: string
    input: string
    permission: string
  }
  bots: {
    title: string
    listLabel: string
    newBot: string
    newBotDraft: string
    emptyTitle: string
    emptyDescription: string
    unsavedBadge: string
    identity: string
    name: string
    namePlaceholder: string
    icon: string
    color: string
    preview: string
    agent: string
    provider: string
    providerDisabled: string
    model: string
    modelPlaceholder: string
    modelHelp: string
    modelInvalid: string
    purpose: string
    purposePlaceholder: string
    purposeHelp: string
    role: string
    rolePlaceholder: string
    roleHelp: string
    workspaces: string
    workspacesAll: string
    workspacesSelected: string
    workspacesHelp: string
    workspacesNone: string
    workspaceUnnamed: string
    yiraTools: string
    yiraToolsNote: string
    toolLabels: {
      sessions_search: string
      session_read: string
      session_open: string
      session_create: string
      bots_call: string
    }
    toolHelps: {
      sessions_search: string
      session_read: string
      session_open: string
      session_create: string
      bots_call: string
    }
    callable: string
    callableHelp: string
    callConfirmTitle: string
    callConfirmPrompt: string
    callConfirmNotice: string
    callConfirmDecline: string
    callConfirmAllow: string
    counter: string
    save: string
    saving: string
    discard: string
    delete: string
    confirmDelete: string
    cancel: string
    deleteFailed: string
    saveFailed: string
    icons: {
      history: string
      eye: string
      activity: string
      book: string
      bug: string
      search: string
      shield: string
      sparkles: string
      wrench: string
      message: string
    }
    colors: {
      amber: string
      violet: string
      lime: string
      sky: string
      rose: string
      emerald: string
      orange: string
      slate: string
    }
    routines: {
      title: string
      newRoutine: string
      note: string
      empty: string
      paused: string
      enabled: string
      runNow: string
      edit: string
      delete: string
      confirmDelete: string
      cancel: string
      save: string
      saving: string
      saveFailed: string
      deleteFailed: string
      runStarted: string
      runSkipped: string
      runNoUpdate: string
      runReported: string
      runFailed: string
      workspaceMissing: string
      name: string
      namePlaceholder: string
      workspace: string
      workspaceChoose: string
      noWorkspaces: string
      instruction: string
      instructionPlaceholder: string
      instructionHelp: string
      when: string
      whenManual: string
      whenDaily: string
      whenInterval: string
      time: string
      days: string
      daysHelp: string
      presetEveryDay: string
      presetWeekdays: string
      every: string
      unit: string
      unitMinutes: string
      unitHours: string
      intervalHelp: string
      intervalInvalid: string
      scheduleManual: string
      scheduleEveryDay: string
      scheduleWeekdays: string
      scheduleDays: string
      scheduleEveryMinutes_one: string
      scheduleEveryMinutes_other: string
      scheduleEveryHours_one: string
      scheduleEveryHours_other: string
      agoNow: string
      agoMinutes: string
      agoHours: string
      agoDays: string
      neverRun: string
      lastRun: string
      lastRunWithOutcome: string
      outcomeStarted: string
      outcomeNoUpdate: string
      outcomeReported: string
      outcomeSkipped: string
      outcomeFailed: string
      nextSoon: string
      nextInMinutes: string
      nextToday: string
      nextTomorrow: string
      nextDay: string
      weekdays: Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', string>
      weekdayNames: Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', string>
      dayLetters: Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', string>
    }
  }
  settings: {
    pageTitle: string
    saved: string
    saveFailed: string
    bots: string
    agentAlerts: string
    agentAlertsDescription: string
    desktopAlerts: string
    desktopAlertsDescription: string
    agentIntegrations: string
    agentInstalled: string
    agentNotInstalled: string
    agentDetecting: string
    enableAgent: string
    agentDisabled: string
    agentStatusRequirement: string
    agentUsageOnly: string
    legacyHooksFound: string
    legacyHooksRemove: string
    worktreesDirectory: string
    worktreesDirectoryDescription: string
    worktreesDirectoryDefault: string
    worktreesDirectoryChoose: string
    worktreesDirectoryReset: string
    modPanels: string
    modPanelsDescription: string
    modPanelsSteps: string
    copyModPanelPrompt: string
    modPanelPromptCopied: string
    showModPanelPrompt: string
    backToAbout: string
    configure: string
    appThemeDescription: string
    windowBackgroundEffect: string
    windowBackgroundNone: string
    windowBackgroundMica: string
    windowBackgroundAcrylic: string
    windowBackgroundTranslucent: string
    windowBackgroundRequiresRestart: string
    windowBackgroundAppliedAfterRestart: string
    windowBackgroundBlurHelp: string
    requiresWindows11: string
    defaultAppearanceDescription: string
    mode: string
    themePreviewHint: string
    followAppTheme: string
    appearance: string
    aboutAndUpdates: string
    supportAndReports: string
    supportDescription: string
    publicReportsHint: string
    privacyPolicy: string
    reportBug: string
    supportLinkError: string
    termsOfUse: string
    advanced: string
    browser: string
    canvas: string
    checkForUpdates: string
    checking: string
    currentVersion: string
    defaultStartPage: string
    delayTimerNativeAttention: string
    delayTimerNativeAttentionDescription: string
    density: string
    language: string
    languageDescription: string
    legalDocumentEnglish: string
    legalDocumentLinkError: string
    legalDocuments: string
    legalDocumentsDescription: string
    english: string
    spanish: string
    fonts: string
    fontsSectionTitle: string
    searchFonts: string
    fontFamily: string
    fontFamilyDescription: string
    interfaceFontFamily: string
    monoFontFamily: string
    bundledFont: string
    useCustomFont: string
    noFontsFound: string
    gridAndSnapping: string
    gridSize: string
    gridVisible: string
    homeUrl: string
    interfaceFontSize: string
    keyboardShortcutCatalog: string
    pressShortcut: string
    resetAllShortcuts: string
    resetToDefault: string
    latestFound: string
    notificationsAndCreation: string
    openRawCanvasJson: string
    restartToInstall: string
    shortcuts: string
    shortcutsHelp: string
    shortcutClosePanelsOrClearSelection: string
    shortcutConfirmDialogAction: string
    shortcutCopySelection: string
    shortcutEditor: string
    shortcutExplorer: string
    shortcutFocusLeftSplitPanel: string
    shortcutFocusRightSplitPanel: string
    shortcutNavigation: string
    shortcutFindInTerminal: string
    shortcutMoveToTrash: string
    shortcutNextTab: string
    shortcutNewAgentSession: string
    shortcutNewlineInPrompt: string
    shortcutOpenHome: string
    shortcutOpenLink: string
    shortcutPaste: string
    shortcutPreviousTab: string
    shortcutRename: string
    shortcutSaveFile: string
    shortcutIssueConflict: string
    shortcutIssueInvalid: string
    shortcutIssueReservedClipboard: string
    shortcutIssueReservedEditing: string
    shortcutIssueReservedSystem: string
    shortcutWarningTerminal: string
    shortcutContextual: string
    shortcutToggleFullscreen: string
    shortcutWindow: string
    snapEnabled: string
    terminal: string
    agents: string
    terminalActivity: string
    terminalActivityDescription: string
    timerNativeAttention: string
    timerNativeAttentionDescription: string
    themeAndActivity: string
    tileContentFontSize: string
    tiles: string
    updateAvailable: string
    updateChecking: string
    updateDiagnostics: string
    updateDiagnosticsDescription: string
    updateDownloaded: string
    updateDownloading: string
    updateDownloadingProgress: string
    updateStatusAvailable: string
    updateStatusChecking: string
    updateStatusDownloaded: string
    updateStatusDownloading: string
    updateStatusError: string
    updateStatusIdle: string
    updateStatusUnsupported: string
    updateStatusUpToDate: string
    updateUnsupported: string
    updateUpToDate: string
    updateUnable: string
    updateWaiting: string
    versionAndReleases: string
    workspaceInternals: string
    theme: string
    light: string
    dark: string
    system: string
  }
  dialogs: {
    closeDialog: string
    confirmationRequired: string
    inputRequired: string
    value: string
    persistedStateWarning: string
  }
  workspace: {
    general: string
    terminal: string
    scripts: string
    agents: string
    sourceControl: string
    repository: string
    selectRepositories: string
    gitDiffEnabled: string
    gitDiffEnabledHelp: string
    noRepositoriesConfigured: string
    configureSourceControl: string
    canvas: string
    grid: string
    workspace: string
    workspaceName: string
    workspaceSettings: string
    workspaceType: string
    rootFolder: string
    noFolderSelected: string
    initialCommand: string
    optionalCommand: string
    customScriptsHelp: string
    noCustomScripts: string
    addCustomScript: string
    customScriptName: string
    customScriptNamePlaceholder: string
    customScriptCommand: string
    customScriptCommandPlaceholder: string
    removeCustomScript: string
    remoteTerminal: string
    saveWorkspace: string
    manageWorkspaces: string
    saveChanges: string
    saving: string
    untitledWorkspace: string
    noRootFolder: string
    selectFolder: string
    clearFolder: string
    remoteTerminalRequirements: string
    remoteTerminalHelpTitle: string
    remoteTerminalHelpMessage: string
    hostTailscaleOrLocal: string
    linuxUser: string
    sshPort: string
    wakeOnLan: string
    wakeOnLanMacAddress: string
    wakeOnLanBroadcastAddress: string
    wakeOnLanUdpPort: string
    wakeOnLanInvalidMac: string
    wakeOnLanInvalidBroadcast: string
    terminalHistory: string
    agentProvider: string
    agentProviders: string
    noAgentProvider: string
    agentProviderHelp: string
    claude: string
    codex: string
    agentProviderArgs: string
    agentProviderArgsPlaceholder: string
    claudeUsageTitle: string
    claudeUsageDescription: string
    claudeUsageActive: string
    claudeUsageInactive: string
    claudeUsageChainable: string
    claudeUsageOutdated: string
    claudeUsageError: string
    claudeUsageLoading: string
    claudeUsageActivate: string
    claudeUsageRepair: string
    claudeUsageDeactivate: string
    claudeUsageEnabledMessage: string
    claudeUsageDisabledMessage: string
    claudeUsageActionError: string
    closeRemoteTerminalHelp: string
    gotIt: string
    editWorkspace: string
    workspaceDraft: string
    applyDraft: string
    saveChangesFailed: string
    willRemove: string
    new: string
    confirmRemovalByName: string
    removeFromYira: string
    undoRemoval: string
    discardDraft: string
    configure: string
    focus: string
    deactivate: string
    actions: string
    deactivateConfirmTitle: string
    deactivateConfirmMessage: string
    deactivateConfirm: string
    deactivateWarning: string
    gitDiffTooltip: string
    gitDiffUnavailable: string
  }
  workspacePanel: {
    explorer: string
    agents: string
    sourceControl: string
    mods: string
    noModPanels: string
    terminalFallback: string
  }
  sourceControl: {
    noChanges: string
    noCommits: string
    unknownDate: string
    noSubject: string
    commits: string
    loadingHistory: string
    loadHistoryError: string
    outgoing_one: string
    outgoing_other: string
    latestRemote: string
    noRemoteComparison: string
    latestLocal: string
    fetchRefs: string
    behind_one: string
    behind_other: string
    ahead_one: string
    ahead_other: string
    pullThenPush: string
    requiresUpstream: string
    working: string
    loading: string
    noBranch: string
    loadingSourceControl: string
    notGitRepository: string
    retry: string
    noUpstream: string
    stagedChanges: string
    changes: string
    commitMessage: string
    commit: string
    commitAndPush: string
    retryOperation: string
    openFile: string
    openPath: string
    noFiles: string
    stageFile: string
    unstageFile: string
    stagePath: string
    unstagePath: string
    stageFolder: string
    unstageFolder: string
    discardFile: string
    discardPath: string
    discardAll: string
    discardFileTitle: string
    discardFileMessage: string
    discardDeleteFileMessage: string
    discardAllTitle: string
    discardAllMessage: string
    discardAllWithUntrackedMessage: string
    discardAllUntrackedMessage: string
    discardWarning: string
    discardConfirm: string
    loadStatusError: string
    loadHistoryErrorFallback: string
    onlyChanged: string
    listView: string
    treeView: string
    refreshAll: string
    noChangedRepositories: string
    repositories: string
    changed: string
    actionFetch: string
    actionSync: string
    repositoriesSummary: string
    recentBranches: string
    localBranches: string
    remoteBranches: string
    createBranch: string
    createBranchFrom: string
    newBranchName: string
    newBranchNameFrom: string
    branchSearchPlaceholder: string
    worktreeInUse: string
    openInBrowser: string
    publishBranch: string
    publishSetUpstream: string
    agentsWorkingInRepository: string
    agentsInRepositoryMessage: string
    changeAnyway: string
    uncommittedChangesIn: string
    changesSwitchQuestion: string
    carryChanges: string
    stashAndSwitch: string
    savedChangesInBranch: string
    savedChangesMessage: string
    applyChanges: string
    abortOperation: string
    abortOperationTitle: string
    abortOperationMessage: string
    branchActions: string
    continueAnyway: string
    continueDisabledReason: string
    continueOperation: string
    filesWithConflicts: string
    noConflictsContinue: string
    mergeBadge: string
    mergeBranchInto: string
    mergeInProgress: string
    operationUncommittedMessage: string
    operationUncommittedTitle: string
    rebaseBadge: string
    rebaseCurrentOnto: string
    rebaseInProgress: string
    rebaseOperation: string
    rebasePublishedMessage: string
    rebasePublishedTitle: string
  }
  tile: {
    terminal: string
    agent: string
    note: string
    browser: string
    timer: string
    files: string
    board: string
    configure: string
    focus: string
    close: string
    detach: string
    attach: string
    newTerminal: string
    newAgent: string
    newNote: string
    newBrowser: string
    newTile: string
    newTimer: string
    newFiles: string
    tileSettings: string
    untitled: string
    notifications: string
  }
  timer: {
    start: string
    pause: string
    reset: string
    minutes: string
    resume: string
    stop: string
    done: string
    addFive: string
    addMinute: string
    subtractMinute: string
    statusReady: string
    statusRunning: string
    statusPaused: string
    statusDone: string
    durationMinutes: string
    endsAt: string
    pausedRemaining: string
    finished: string
  }
  zen: {
    label: string
    toggle: string
    toggleDescription: string
    start: string
    stop: string
    exit: string
    waiting: string
    summaryCompleted: string
    summaryStopped: string
    summaryEmpty: string
    whileAway: string
    goTo: string
    back: string
    ago: string
    justNow: string
    timer: string
    openTimer: string
    fullScreen: string
    fullScreenHint: string
    goToWorkspace: string
  }
  files: {
    actions: string
    clearFilter: string
    copiedRelativePath: string
    copiedCurrentPath: string
    copyCurrentPath: string
    copyRelativePath: string
    directory: string
    emptyFolder: string
    file: string
    fileOperationFailed: string
    filterFolder: string
    folder: string
    ignored: string
    itemCount_one: string
    itemCount_other: string
    loadingFiles: string
    name: string
    noMatches: string
    noWorkspaceFolder: string
    noWorkspaceFolderMessage: string
    openFolder: string
    path: string
    revealInExplorer: string
    newFile: string
    newFolder: string
    showHidden: string
    hideHidden: string
    rename: string
    copyPath: string
    moveToTrash: string
    trashTitle: string
    trashMessage: string
    trashConfirm: string
    entryName: string
    nameExists: string
    nameMissing: string
    errorEmpty: string
    errorInvalidSegment: string
    errorInvalidCharacter: string
    errorReservedName: string
    errorTrailingDotOrSpace: string
    errorTooLong: string
    errorAbsolutePath: string
    retry: string
    size: string
    type: string
    editor: string
    preview: string
    markdownEdit: string
    markdownSplit: string
    markdownPreview: string
    imageUnavailable: string
    saved: string
    diffSideBySide: string
    diffInline: string
    openDiffFile: string
    diffLoading: string
    diffBinary: string
    diffTooLarge: string
    diffNoChanges: string
    diffStaged: string
    diffWorkingTree: string
    dirty: string
    conflict: string
    missing: string
    unsupported: string
    reload: string
    overwrite: string
  }
  terminal: {
    shellProfiles: string
    command: string
    optionalStartupCommand: string
    refreshTerminal: string
    restart: string
    sshConnectionClosed: string
    reconnect: string
    reconnecting: string
    wakeOnLanPreparing: string
    wakeOnLanPacketSent: string
    wakeOnLanHostOnline: string
    wakeOnLanSshReady: string
    wakeOnLanUnconfirmed: string
    searchPlaceholder: string
    searchNoResults: string
    searchPrevious: string
    searchNext: string
    searchCaseSensitive: string
    searchWholeWord: string
    searchRegex: string
    searchClose: string
  }
  canvas: {
    clearSelection: string
    showAll: string
  }
  board: {
    addNote: string
    approve: string
    backlog: string
    boardView: string
    close: string
    history: string
    newTask: string
    open: string
    reject: string
    searchHistory: string
    workspaceBoard: string
  }
  update: {
    downloading: string
    restartToInstall: string
    restartToInstallMessage: string
    dismissBanner: string
  }
  shortcuts: {
    focus: string
    canvas: string
    grid: string
    split: string
    toggleSidebar: string
  }
  ui: {
    boardType: string
    boardContext: string
    boardRelated: string
    addNote: string
    deleteBacklogTask: string
    copyMcpConfig: string
    newTask: string
    searchHistory: string
    back: string
    forward: string
    reload: string
    openExternally: string
    webSurface: string
    createWorkspaceContent: string
    moveTile: string
    resizeSplit: string
    color: string
    loadingNote: string
    noteUntitled: string
    noteEdited: string
    noteWordCount_one: string
    noteWordCount_other: string
    rawState: string
    applyJson: string
    noItemsOpen: string
    configureTile: string
    focusTile: string
    closeTile: string
    detachTile: string
    attachTile: string
    hours: string
    seconds: string
    loadDuration: string
    startTimer: string
    stopTimer: string
    resetTimer: string
    unableToLoadDirectory: string
    searchWorkspaceFiles: string
    searchFiles: string
    closeSearch: string
    typeToSearchFiles: string
    searching: string
    noFilesFound: string
    emptyFolder: string
    shellProfiles: string
    noteType: string
    updates: string
    dismissUpdateBanner: string
    noteSuffix: string
    closedTasks_one: string
    closedTasks_other: string
    taskCount_one: string
    taskCount_other: string
    taskFallback: string
    boardBacklog: string
    boardReady: string
    boardInProgress: string
    boardReview: string
    boardDone: string
    empty: string
    tileUnavailable: string
    loadingTile: string
    emptyGrid: string
    newTerminal: string
    newBrowser: string
    newTimer: string
    newNote: string
    editAction: string
    renameAction: string
    duplicateAction: string
    refreshAction: string
    muteActivity: string
    unmuteActivity: string
    muteNotifications: string
    unmuteNotifications: string
    lock: string
    unlock: string
    openMarkdownTile: string
    openFileTile: string
    copyPath: string
    openBrowserTile: string
    copyUrl: string
    copyText: string
    cut: string
    paste: string
    selectAll: string
    sendToPrompt: string
    gridFull: string
    gridFullMessage: string
    refreshTerminal: string
    refreshTerminalMessage: string
    refreshBrowser: string
    refreshBrowserMessage: string
    refreshNote: string
    refreshNoteMessage: string
    refreshTile: string
    refreshTileMessage: string
    captureTaskTitle: string
    captureWork: string
    title: string
    task: string
    deleteTask: string
    deleteTaskMessage: string
    rejectTask: string
    rejectTaskMessage: string
    requiredNote: string
    show: string
    updateReady: string
    restartUpdateMessage: string
    downloadingUpdate: string
    updateFound: string
    noteEditMode: string
    notePreviewMode: string
    noteSplitMode: string
    tileTypeFile: string
    yiraTile: string
    tileComingSoon: string
    saveTile: string
    keepRunning: string
    keepCurrent: string
    keepEditing: string
    keepTask: string
    remove: string
    updateProgress: string
    downloadingUpdateUnknown: string
    updateFoundUnknown: string
    editTile: string
    remoteSsh: string
    configureRemoteTerminalFirst: string
    opensshMissing: string
    createSshTerminal: string
    configureStatus: string
    opensshMissingStatus: string
    usage: string
    unavailable: string
    resetUnavailable: string
    usageResets: string
    fiveHourShort: string
    weeklyShort: string
    providerAgent: string
    downloadingUpdateMessage: string
    lockedStatus: string
    unlockedStatus: string
    errorStatus: string
    richStatus: string
    markdownStatus: string
    taskDetails: string
    createTask: string
    thisTile: string
    closeTileMessage: string
    keepOpen: string
    ready: string
    missing: string
    richNote: string
    markdownNote: string
    command: string
    optionalStartupCommand: string
    toggleZoom: string
    focusReading: string
  }
}

const en: TranslationResources = {
  common: {
    add: 'Add',
    apply: 'Apply',
    back: 'Back',
    cancel: 'Cancel',
    close: 'Close',
    confirm: 'Confirm',
    continue: 'Continue',
    create: 'Create',
    delete: 'Delete',
    edit: 'Edit',
    error: 'Error',
    loading: 'Loading…',
    name: 'Name',
    none: 'None',
    open: 'Open',
    refresh: 'Refresh',
    remove: 'Remove',
    save: 'Save',
    search: 'Search',
    settings: 'Settings',
    tileCount_one: '{{count}} tile',
    tileCount_other: '{{count}} tiles',
  },
  app: {
    welcome: 'Welcome to {{name}}',
    activeSurfaces: 'Active Surfaces',
    createFirstWorkspace: 'Create your first workspace',
    emptyWorkspace: 'Create a terminal, note, browser, timer, files tile, or workspace board.',
    firstWorkspaceSetup: 'First Workspace Setup',
    newWorkspace: 'New Workspace',
    openFolder: 'Open Folder',
    manageWorkspaces: 'Manage Workspaces',
    crashTitle: 'Something went wrong',
    crashDescription: 'The window hit an unexpected error. Terminals and agents keep running in the background; reloading the window reconnects to them.',
    crashDetails: 'Error details',
    crashCopy: 'Copy details',
    crashReload: 'Reload window',
  },
  sidebar: {
    workspaces: 'Workspaces',
    workspaceCount_one: '{{count}} workspace',
    workspaceCount_other: '{{count}} workspaces',
    emptyWorkspaces: 'Create a workspace to see it here.',
    workspaceActions: 'Workspace actions',
    collapse: 'Collapse sidebar',
    open: 'Open sidebar',
    home: 'Home',
    noActiveWorkspaces: 'No active workspaces',
  },
  workspaceSwitcher: {
    label: 'Switch workspace',
    allWorkspaces: 'All workspaces',
    waitingElsewhere_one: '{{count}} agent waiting in another workspace',
    waitingElsewhere_other: '{{count}} agents waiting in other workspaces',
    failedElsewhere_one: '{{count}} agent failed in another workspace',
    failedElsewhere_other: '{{count}} agents failed in other workspaces',
  },
  workspaceHome: {
    title: 'What are you working on?',
    subtitle: 'Pick up where you left off, or start a new workspace.',
    newProject: 'New project',
    newProjectDescription: 'Set up a workspace for a new project.',
    searchPlaceholder: 'Search workspaces',
    noResults: 'No workspaces match your search.',
    active: 'Active',
    lastUsedMinute_one: '{{count}} minute ago',
    lastUsedMinute_other: '{{count}} minutes ago',
    lastUsedHour_one: '{{count}} hour ago',
    lastUsedHour_other: '{{count}} hours ago',
    lastUsedDay_one: '{{count}} day ago',
    lastUsedDay_other: '{{count}} days ago',
    lastUsedWeek_one: '{{count}} week ago',
    lastUsedWeek_other: '{{count}} weeks ago',
  },
  workspaceAgents: {
    statusWaiting: 'Waiting for your reply',
    statusReady: 'Finished',
    statusFailed: 'Failed',
    statusWorking: 'Working',
    actions: 'Agent actions',
    pin: 'Pin to top',
    unpin: 'Unpin',
    waitingCount_one: '{{count}} waiting',
    waitingCount_other: '{{count}} waiting',
    failedCount_one: '{{count}} failed',
    failedCount_other: '{{count}} failed',
    readyCount_one: '{{count}} ready',
    readyCount_other: '{{count}} ready',
    workingCount_one: '{{count}} working',
    workingCount_other: '{{count}} working',
  },
  activity: {
    activity: 'Activity',
    openWorkspace: 'Open workspace',
    goToTerminal: 'Go to terminal',
    emptyTitle: 'No active workspaces',
    emptyMessage: 'Open a workspace to see it here. Only workspaces visited in this session appear.',
    terminals_one: '{{count}} terminal',
    terminals_other: '{{count}} terminals',
    workingCount: '{{count}} working',
    noAgentsRunning: 'No agents running',
    statusActive: 'Terminals active',
    statusUnread: 'Unreviewed output',
    statusIdle: 'No activity',
    agents: 'Agents',
    windowFiveHour: '5 h window',
    windowWeekly: 'Weekly',
    tokensToday: 'Tokens today',
    sessionsToday: 'Sessions today',
    topModel: 'Top model',
    credits: 'Credits',
    limitReached: 'Limit reached',
    recentSessions: 'Recent sessions',
    noUsageData: 'Usage data unavailable',
    noTodayData: 'No data for today',
    noData: 'No data',
    projection: 'Projection',
    beforeReset: 'before reset',
    atReset: 'at reset',
    hourlyTokens: 'Tokens by hour',
    linesAdded: 'Lines added',
    linesRemoved: 'Lines removed',
    showDetails: 'Show details',
    hideDetails: 'Hide details',
    noCredits: 'None',
    unlimitedCredits: 'Unlimited',
    no: 'No',
    context: 'Context',
    noAgentsEnabled: 'No agents enabled',
    enableAgentsHint: 'Enable an agent in Settings › Agents to see its usage here.',
    all: 'All',
    updatedAt: 'Updated {{time}}',
    indexing: 'Indexing history…',
    workspaces: 'Workspaces',
    totalTokens: 'Total tokens',
    sessionsSub: '{{count}} sessions',
    inputOutput: 'Input + output',
    noCache: 'excluding cache',
    cacheHit: 'Cache hit',
    sessions: 'Sessions',
    withoutSubagents: 'without subagents',
    lines: 'Lines +/−',
    claudeOnly: 'reported by Claude only',
    topWorkspace: 'Most active workspace',
    workspaceTokens: 'tokens by workspace',
    tokensPerHour: 'Tokens per hour',
    tokensPerDay: 'Tokens per day',
    planLimits: 'Plan limits',
    byWorkspace: 'By workspace',
    byModel: 'By model',
    tokenMix: 'Token mix',
    period: { today: 'Today', '7d': '7 days', '30d': '30 days' },
    noPeriodData: 'No data in this period',
    agentFilter: 'Agent filter',
    periodFilter: 'Period filter',
    cacheReadAmount: '{{count}} read from cache',
    requests: 'Requests',
    requestsSub: 'Includes subagents',
    requestsValue: '{{value}} req',
    byAgent: 'By agent',
    token: { cacheRead: 'Cache read', cacheWrite: 'Cache write', input: 'Input', output: 'Output', cached: 'Cached', reasoning: 'Reasoning' },
  },
  scripts: {
    title: 'Scripts',
    packageJson: 'package.json',
    customCommands: 'Custom commands',
    moreScripts: 'More scripts ({{count}})',
    editCommands: 'Edit commands…',
    addCommand: 'Add command…',
    otherProcesses: 'Other processes',
    running: 'Running',
    exited: 'Exited',
    exitCode: 'Exited with code {{code}}',
    noPackageScripts: 'No package.json scripts found in this workspace.',
    commandPlaceholder: 'Run a command, e.g. git pull',
    commandInputLabel: 'Run a one-off command in this workspace',
    recentCommands: 'Recent commands',
    dismissCommand: 'Dismiss',
    saveCommand: 'Save command',
    runScript: 'Run script',
    stopScript: 'Stop script',
    showOutput: 'Show output',
    hideOutput: 'Hide output',
    output: 'Output',
    restart: 'Restart',
    closeOutput: 'Close output',
    outputUnavailable: 'Output is unavailable.',
    runFailed: 'Unable to run this script.',
    stopFailed: 'Unable to stop this script.',
    saveFailed: 'Unable to save this command.',
  },
  terminalActivity: {
    'needs-input': 'Needs input',
    working: 'Working',
    unread: 'Unreviewed activity',
    output: 'Terminals active',
    done: 'Completed activity',
    error: 'Failed',
    idle: 'No detected activity',
    exited: 'Exited',
    summary: '{{working}} working; {{needsInput}} need input; {{error}} failed; {{done}} completed; {{unread}} unreviewed output events; {{recentOutput}} terminals with recent output',
  },
  agents: {
    title: 'Agents',
    unconfigured: 'Choose an agent provider in this workspace to view its sessions and history.',
    configureWorkspace: 'Configure workspace',
    running: 'Running sessions',
    noRunning: 'No running agent sessions',
    history: 'History',
    loadHistory: 'Load history',
    refreshHistory: 'Refresh history',
    searchPlaceholder: 'Search title or preview',
    idleHistory: 'History is loaded on demand.',
    loadingHistory: 'Loading local history…',
    historyError: 'Unable to load local history.',
    noHistory: 'No agent history found.',
    noSearchResults: 'No history matches this search.',
    previousPage: 'Previous',
    nextPage: 'Next',
    historyPage: 'Page {{page}}',
    resumeInTile: 'Resume in an agent tile',
    resumeInAgentsView: 'Resume in Agents View',
    viewConversation: 'View conversation',
    conversationTitle: 'Conversation',
    loadingConversation: 'Loading conversation…',
    conversationError: 'Unable to load this conversation.',
    conversationNotFound: 'This conversation could not be found.',
    conversationEmpty: 'This conversation has no entries.',
    loadEarlier: 'Load earlier',
    entries: '{{count}} entries',
    truncatedEntry: 'This entry was shortened.',
    closeConversation: 'Close conversation',
    you: 'You',
    agent: 'Agent',
    claude: 'Claude',
    codex: 'Codex',
    resumeError: 'Unable to resume this agent session.',
    unknownTitle: 'Untitled session',
    unknownDate: 'Unknown date',
    cwdUnavailable: 'cwd unavailable',
    model: 'Model',
    messages: 'Messages',
    started: 'Started',
    lastActivity: 'Last activity',
  },
  agentsView: {
    title: 'Agents',
    worktreeKeptTitle: 'Worktree kept',
    worktreeKeptMessage: 'The worktree has changes and was kept at {{path}}.',
    worktreePathUnavailable: 'an unknown path',
    closeSessionErrorTitle: 'Could not close agent session',
    closeActiveSessionTitle: 'Close agent session?',
    closeWorkingSessionMessage: 'The agent is still working. Closing the session interrupts it.',
    closeNeedsInputSessionMessage: 'The agent has not finished and is waiting for your input. Closing the session stops it.',
    emptyTitle: 'No agent sessions in this view',
    emptyDescription: 'Start a session to see its live terminal here.',
    newAgentSession: 'New agent session',
    agentSession: 'Agent Session',
    unknownTitle: 'Untitled session',
    closeSession: 'Close session',
    maximizeSession: 'Maximize session',
    temporaryBadgeTitle: 'Temporary agent session. It closes with the agent and is not saved with the workspace.',
    pinSession: 'Keep as agent tile',
    pinSessionWorktreeDisabled: 'Sessions in a worktree cannot be kept as a tile',
    pinSessionTitle: 'Keep this session as an agent tile?',
    pinSessionMessage: 'The session stays where it is and becomes an agent tile saved with the workspace. The agent keeps running and is not restarted. Closing the tile ends the agent.',
    pinSessionConfirm: 'Keep as tile',
    pinSessionErrorTitle: 'Could not move agent session',
    statusWorking: 'Working',
    statusNeedsInput: 'Needs input',
    statusDone: 'Done',
    statusExited: 'Exited',
    exitedMessage: 'Session exited',
    provider: 'Provider',
    claude: 'Claude',
    codex: 'Codex',
    workspace: 'Workspace',
    unnamedWorkspace: 'Unnamed workspace',
    noUsableWorkspace: 'No workspace has an enabled agent.',
    closeDialog: 'Close dialog',
    prompt: 'Prompt (optional)',
    promptPlaceholder: 'Describe what you want the agent to do, or leave it empty. Enter starts the session; Shift+Enter adds a line.',
    bot: 'Bot',
    noBot: 'No bot',
    providerSetByBot: 'set by the bot',
    botPromptPlaceholder: 'Instruction for {{name}} (optional)',
    removePromptImage: 'Remove image',
    promptImageAlt: 'Attached image',
    promptImageAttachError: 'Could not attach image.',
    promptImageLimit: 'You can attach up to 10 images.',
    promptImageTooLarge: 'Each image must be 10 MB or smaller.',
    promptTooLong: 'The prompt has {{length}} characters. The limit is {{max}}.',
    promptInvalidCharacters: 'The prompt contains control characters, such as color codes copied from a terminal. Remove them to start the session.',
    worktree: 'Worktree',
    worktreeDescription: 'Run in a git worktree',
    worktreeNone: 'No worktree',
    worktreeSearch: 'Search branch or module',
    worktreeWorkspaceFolder: 'Workspace folder',
    worktreeNew: 'New worktree',
    worktreeNewDescription: 'New branch in the modules you choose',
    worktreeNewCount_one: 'New worktree · {{count}} module',
    worktreeNewCount_other: 'New worktree · {{count}} modules',
    worktreeModules_one: '{{count}} module',
    worktreeModules_other: '{{count}} modules',
    worktreeExisting: 'Existing worktrees',
    worktreeLoading: 'Looking for worktrees…',
    worktreeLoadError: 'Could not list the worktrees',
    worktreeNoneFound: 'No existing worktrees',
    worktreeNoMatches: 'No worktree matches the search',
    worktreeCreatedByYira: 'Created by Yira',
    worktreeNoSharedFolder: 'No shared folder: choose one module',
    worktreeDetached: 'Detached at {{head}}',
    worktreeMissing: 'Folder not found',
    worktreeClean: 'Clean',
    worktreeChanges_one: '{{count}} change',
    worktreeChanges_other: '{{count}} changes',
    worktreeSessions_one: '{{count}} session',
    worktreeSessions_other: '{{count}} sessions',
    worktreeSummaryNew: 'Creates a new branch in {{modules}} under {{path}}. When the session closes, it is removed if it has no changes or commits.',
    worktreeName: 'Name',
    worktreeNamePlaceholder: 'Optional: generated if empty',
    worktreeNameInvalid: 'Git does not accept this branch name. Use letters, numbers, ".", "_", "-" and "/", starting with a letter or number.',
    worktreeSummaryNewNamed: 'Creates the branch {{branch}} in {{modules}}, in the folder {{folder}} under {{path}}. When the session closes, it is removed if it has no changes or commits.',
    worktreeSummaryNewEmpty: 'Choose at least one module.',
    worktreeSummaryExisting: 'Starts in {{path}} and works on {{modules}}. Yira keeps this worktree when the session closes.',
    worktreeKeptSharedMessage: 'Another session is still using this worktree, so it was kept at {{path}}.',
    createSession: 'Create session',
    creatingSession: 'Creating session…',
    shortcutLabel: 'Shortcut: {{shortcut}}',
  },
  agentAlert: {
    completed: 'Finished',
    failed: 'Failed',
    input: 'Needs your reply',
    permission: 'Asking for permission',
  },
  commandPalette: {
    title: 'Palette',
    placeholder: 'Search sessions, workspaces, actions, or files…',
    actionsPlaceholder: 'Filter actions…',
    newSession: 'New agent session',
    newSessionWithPrompt: 'New session with “{{prompt}}” as prompt',
    lastUsed: 'last',
    current: 'current',
    sectionAttention: 'Needs attention',
    sectionRecent: 'Recent',
    sectionActive: 'Active',
    sectionSessions: 'Sessions',
    sectionWorkspaces: 'Workspaces',
    sectionActions: 'Actions',
    sectionFiles: 'Files',
    showMore: 'Show {{count}} more',
    noResults: 'No results for “{{query}}”',
    footerMove: 'move',
    footerOpen: 'open',
    footerSplit: 'open in split',
    footerActions: 'session actions',
    footerClose: 'close',
    footerRun: 'run',
    footerBack: 'back',
    prefixActions: 'actions',
    prefixSessions: 'sessions',
    prefixWorkspaces: 'workspaces',
    prefixFiles: 'files',
    providerClaude: 'Claude',
    providerCodex: 'Codex',
    dialogLabel: 'Command palette',
    back: 'Back to the palette',
    sessionOpen: 'Open',
    sessionOpenSplit: 'Open in Split',
    sessionPin: 'Pin as tile',
    sessionCopyBranch: 'Copy branch name',
    sessionClose: 'Close session',
    actionViewFocus: 'Focus view',
    actionViewSplit: 'Split view',
    actionViewGrid: 'Grid view',
    actionViewCanvas: 'Canvas view',
    actionOpenHome: 'Open home',
    actionNewTerminal: 'New terminal',
    actionNewAgentTile: 'New agent tile',
    actionNewNote: 'New note',
    actionNewBrowser: 'New browser',
    actionToggleSidebar: 'Show or hide the sidebar',
    actionToggleWorkspacePanel: 'Show or hide the workspace panel',
    actionOpenSettings: 'Open settings',
    actionRunScript: 'Run {{name}}',
  },
  bots: {
    title: 'Bots',
    listLabel: 'Bots',
    newBot: 'New bot',
    newBotDraft: 'New bot',
    emptyTitle: 'No bots yet',
    emptyDescription: 'A bot is a preconfigured agent session: a role, provider and model that you can start with one choice.',
    unsavedBadge: 'Unsaved',
    identity: 'Identity',
    name: 'Name',
    namePlaceholder: 'Bot name',
    icon: 'Icon',
    color: 'Color',
    preview: 'Preview',
    agent: 'Agent',
    provider: 'Provider',
    providerDisabled: 'Provider disabled in Settings › Agents',
    model: 'Model',
    modelPlaceholder: 'CLI default',
    modelHelp: 'Alias or full name, for example sonnet or opus. Empty uses the CLI default.',
    modelInvalid: 'Use only letters, numbers and . _ : - [ ] characters (up to 64).',
    purpose: 'What it is for',
    purposePlaceholder: 'Short description of what this bot does',
    purposeHelp: 'Shown when choosing the bot while creating a session.',
    role: 'Role',
    rolePlaceholder: 'Instructions for the agent',
    roleHelp: 'Added to the agent system instructions every time a session starts with this bot.',
    workspaces: 'Workspaces',
    workspacesAll: 'All workspaces',
    workspacesSelected: 'Only these',
    workspacesHelp: 'The bot only appears and runs in these workspaces.',
    workspacesNone: 'No workspaces available.',
    workspaceUnnamed: 'Unnamed',
    yiraTools: 'Yira tools',
    yiraToolsNote: 'Tools apply to new sessions of this bot.',
    toolLabels: {
      sessions_search: 'Search earlier sessions',
      session_read: 'Read sessions',
      session_open: 'Open sessions',
      session_create: 'Start sessions',
      bots_call: 'Call other bots',
    },
    toolHelps: {
      sessions_search: 'Find past Claude and Codex sessions by what was said in them.',
      session_read: 'Read the messages of a session it found.',
      session_open: 'Reopen a past session in a new tile, or show it if it is running.',
      session_create: 'Start a new session with a handoff message.',
      bots_call: 'Start a bot that allows being called, after you confirm.',
    },
    callable: 'Other bots can call this bot',
    callableHelp: 'It appears in bots_list for bots that have “Call other bots”.',
    callConfirmTitle: '{{caller}} wants to start {{target}}',
    callConfirmPrompt: 'Message it will receive',
    callConfirmNotice: 'A new {{target}} session starts in this workspace. It appears in the sidebar.',
    callConfirmDecline: 'Decline',
    callConfirmAllow: 'Allow',
    counter:'{{current}} / {{max}}',
    save: 'Save bot',
    saving: 'Saving…',
    discard: 'Discard changes',
    delete: 'Delete bot',
    confirmDelete: 'Confirm delete',
    cancel: 'Cancel',
    deleteFailed: 'The bot could not be deleted.',
    saveFailed: 'The bot could not be saved.',
    icons: {
      history: 'History',
      eye: 'Eye',
      activity: 'Activity',
      book: 'Book',
      bug: 'Bug',
      search: 'Search',
      shield: 'Shield',
      sparkles: 'Sparkles',
      wrench: 'Wrench',
      message: 'Message',
    },
    colors: {
      amber: 'Amber',
      violet: 'Violet',
      lime: 'Lime',
      sky: 'Sky',
      rose: 'Rose',
      emerald: 'Emerald',
      orange: 'Orange',
      slate: 'Slate',
    },
    routines: {
      title: 'Routines',
      newRoutine: 'New routine',
      note: 'Routines run only while Yira is open. Runs missed while it was closed become a single run when it opens.',
      empty: 'No routines yet. A routine opens a new session of this bot on its own.',
      paused: 'Paused after repeated failures',
      enabled: 'Enabled',
      runNow: 'Run now',
      edit: 'Edit',
      delete: 'Delete',
      confirmDelete: 'Confirm delete',
      cancel: 'Cancel',
      save: 'Save routine',
      saving: 'Saving…',
      saveFailed: 'Could not save the routine.',
      deleteFailed: 'Could not delete the routine.',
      runStarted: 'Started',
      runSkipped: 'Skipped: previous run still open',
      runNoUpdate: 'No news',
      runReported: 'Opened a session',
      runFailed: 'The run failed.',
      workspaceMissing: 'Workspace removed',
      name: 'Name',
      namePlaceholder: 'Morning summary',
      workspace: 'Workspace',
      workspaceChoose: 'Choose a workspace',
      noWorkspaces: 'This bot is not enabled for any workspace. Enable it in Workspaces first.',
      instruction: 'Instruction',
      instructionPlaceholder: 'Summarize yesterday\'s commits',
      instructionHelp: 'Describe one run. Do not include the schedule (write “summarize yesterday\'s commits”, not “every morning summarize…”). If the bot replies NO_UPDATE, the session closes silently.',
      when: 'When',
      whenManual: 'Manual only',
      whenDaily: 'At a time',
      whenInterval: 'Every',
      time: 'Time',
      days: 'Days',
      daysHelp: 'No days selected means every day.',
      presetEveryDay: 'Every day',
      presetWeekdays: 'Weekdays',
      every: 'Every',
      unit: 'Unit',
      unitMinutes: 'minutes',
      unitHours: 'hours',
      intervalHelp: 'At least {{minutes}} minutes.',
      intervalInvalid: 'Enter a whole number, at least {{minutes}} minutes.',
      scheduleManual: 'Manual only',
      scheduleEveryDay: 'Every day at {{time}}',
      scheduleWeekdays: 'Weekdays at {{time}}',
      scheduleDays: '{{days}} at {{time}}',
      scheduleEveryMinutes_one: 'Every minute',
      scheduleEveryMinutes_other: 'Every {{count}} minutes',
      scheduleEveryHours_one: 'Every hour',
      scheduleEveryHours_other: 'Every {{count}} hours',
      agoNow: 'just now',
      agoMinutes: '{{count}} min ago',
      agoHours: '{{count}} h ago',
      agoDays: '{{count}} d ago',
      neverRun: 'Never run',
      lastRun: 'Last run {{ago}}',
      lastRunWithOutcome: 'Last run {{ago}} · {{outcome}}',
      outcomeStarted: 'running',
      outcomeNoUpdate: 'no news',
      outcomeReported: 'opened a session',
      outcomeSkipped: 'skipped, previous run still open',
      outcomeFailed: 'failed: {{error}}',
      nextSoon: 'Next: soon',
      nextInMinutes: 'Next: in {{count}} min',
      nextToday: 'Next: today {{time}}',
      nextTomorrow: 'Next: tomorrow {{time}}',
      nextDay: 'Next: {{day}} {{time}}',
      weekdays: { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' },
      weekdayNames: {
        mon: 'Monday',
        tue: 'Tuesday',
        wed: 'Wednesday',
        thu: 'Thursday',
        fri: 'Friday',
        sat: 'Saturday',
        sun: 'Sunday',
      },
      dayLetters: { mon: 'M', tue: 'T', wed: 'W', thu: 'T', fri: 'F', sat: 'S', sun: 'S' },
    },
  },
  settings: {
    pageTitle: 'Settings',
    saved: 'Saved',
    saveFailed: 'Could not save settings.',
    bots: 'Bots',
    agentAlerts: 'Agent alerts',
    agentAlertsDescription: 'Show semantic completion and intervention alerts from Codex and Claude.',
    desktopAlerts: 'Desktop notifications',
    desktopAlertsDescription: 'Show a system notification and play a sound when an agent finishes or needs a reply while Yira is in the background. Clicking it opens the session.',
    agentIntegrations: 'Agent integrations',
    agentInstalled: '{{path}} found',
    agentNotInstalled: 'Not installed on this machine',
    agentDetecting: 'Checking installation…',
    enableAgent: 'Enable agent',
    agentDisabled: 'Off. Yira does not read its files or show it in Activity.',
    agentStatusRequirement: 'Live status requires version {{version}} or later.',
    agentUsageOnly: 'Shows usage in Activity. It can\'t be opened as a session yet.',
    legacyHooksFound: 'Yira no longer needs the hooks it installed earlier.',
    legacyHooksRemove: 'Remove',
    worktreesDirectory: 'Worktree folder',
    worktreesDirectoryDescription: 'Where new agent worktrees are created. When unset, a workspace on a container folder uses .worktrees inside it, and a workspace that is a repository uses the Yira folder. Existing worktrees stay where they are.',
    worktreesDirectoryDefault: 'Default: .worktrees in the container folder, or worktrees in the Yira folder',
    worktreesDirectoryChoose: 'Choose folder',
    worktreesDirectoryReset: 'Use default',
    modPanels: 'Claude Code mod panels',
    modPanelsDescription: 'Mods running in a Claude Code session started from a Yira terminal can show interactive panels in the Mods tab of the right panel.',
    modPanelsSteps: 'Copy the prompt and paste it into Claude Code to create a mod or adapt an existing one. It explains how the mod connects with Yira, which elements it can draw and includes the client to copy into the mod.',
    copyModPanelPrompt: 'Copy prompt',
    modPanelPromptCopied: 'Prompt copied',
    showModPanelPrompt: 'Show prompt',
    backToAbout: 'Back to About',
    configure: 'Configure',
    appThemeDescription: 'Applies to the interface and terminals that follow the application theme.',
    windowBackgroundEffect: 'Window background effect',
    windowBackgroundNone: 'None',
    windowBackgroundMica: 'Mica',
    windowBackgroundAcrylic: 'Acrylic',
    windowBackgroundTranslucent: 'Translucent',
    windowBackgroundRequiresRestart: 'Yira must restart for this setting to take effect.',
    windowBackgroundAppliedAfterRestart: 'It will be applied when Yira restarts.',
    windowBackgroundBlurHelp: 'Blur depends on your desktop: in GNOME, use the Blur my Shell extension (Applications, Yira class); in KDE, Hyprland, and other compositors, add a blur rule for the Yira class.',
    requiresWindows11: 'Requires Windows 11 or Linux',
    defaultAppearanceDescription: 'Applies only to the Default theme.',
    mode: 'Mode',
    themePreviewHint: 'Changes apply and save instantly.',
    followAppTheme: 'Default · Follow application',
    appearance: 'Appearance',
    aboutAndUpdates: 'About & Updates',
    supportAndReports: 'Support and reports',
    supportDescription: 'This public GitHub repository hosts bug reports, questions, and suggestions.',
    publicReportsHint: 'Reports are public. A GitHub account is required to submit a report.',
    privacyPolicy: 'Privacy Policy',
    reportBug: 'Report a bug',
    supportLinkError: 'Could not open the browser. Copy the repository link and open it in your browser.',
    termsOfUse: 'Terms of Use / EULA',
    advanced: 'Advanced',
    browser: 'Browser',
    canvas: 'Canvas',
    checkForUpdates: 'Check for updates',
    checking: 'Checking…',
    currentVersion: 'Current version',
    defaultStartPage: 'Default start page',
    delayTimerNativeAttention: 'Delay timer native attention',
    delayTimerNativeAttentionDescription: 'Wait 10 seconds before requesting native attention for completed timers.',
    density: 'Density',
    language: 'Language',
    languageDescription: 'Choose the language used throughout Yira.',
    legalDocumentEnglish: 'This document is provided in English and is included in this Yira build for offline reading.',
    legalDocumentLinkError: 'Could not open this link in the browser. Copy the link and open it in your browser.',
    legalDocuments: 'Legal documents',
    legalDocumentsDescription: 'Read the versioned documents included with this Yira build. No internet connection is required.',
    english: 'English',
    spanish: 'Español',
    fonts: 'Fonts',
    fontsSectionTitle: 'Size and family',
    searchFonts: 'Search fonts',
    fontFamily: 'Font family',
    fontFamilyDescription: 'Choose fonts installed on this computer.',
    interfaceFontFamily: 'Interface font',
    monoFontFamily: 'Terminal and code font',
    bundledFont: '{{name}} (bundled)',
    useCustomFont: 'Use “{{name}}”',
    noFontsFound: 'No installed fonts match',
    gridAndSnapping: 'Grid and snapping',
    gridSize: 'Grid size',
    gridVisible: 'Grid visible',
    homeUrl: 'Home URL',
    interfaceFontSize: 'Interface font size',
    keyboardShortcutCatalog: 'Keyboard shortcuts',
    pressShortcut: 'Press a shortcut…',
    resetAllShortcuts: 'Reset all',
    resetToDefault: 'Reset to default',
    latestFound: 'Latest found: v{{version}}',
    notificationsAndCreation: 'Notifications and creation',
    openRawCanvasJson: 'Open raw canvas JSON',
    restartToInstall: 'Restart to install',
    shortcuts: 'Shortcuts',
    shortcutsHelp: 'Click a shortcut and press a new combination. Esc cancels. Shortcuts shown as plain text can\'t be changed.',
    shortcutClosePanelsOrClearSelection: 'Close panels or clear selection',
    shortcutConfirmDialogAction: 'Confirm dialog action',
    shortcutCopySelection: 'Copy selection',
    shortcutEditor: 'Editor',
    shortcutExplorer: 'Explorer',
    shortcutFocusLeftSplitPanel: 'Focus left split panel',
    shortcutFocusRightSplitPanel: 'Focus right split panel',
    shortcutNavigation: 'Navigation',
    shortcutFindInTerminal: 'Find in terminal',
    shortcutMoveToTrash: 'Move to trash',
    shortcutNextTab: 'Next tab',
    shortcutNewAgentSession: 'New agent session',
    shortcutNewlineInPrompt: 'New line in prompt',
    shortcutOpenHome: 'Open home',
    shortcutOpenLink: 'Open link',
    shortcutPaste: 'Paste',
    shortcutPreviousTab: 'Previous tab',
    shortcutRename: 'Rename',
    shortcutSaveFile: 'Save file',
    shortcutIssueConflict: 'Already used by "{{name}}".',
    shortcutIssueInvalid: 'Use a combination with Ctrl, Cmd, or Alt and a letter, number, or named key.',
    shortcutIssueReservedClipboard: 'Reserved for copy and paste.',
    shortcutIssueReservedEditing: 'Reserved for text editing and saving.',
    shortcutIssueReservedSystem: 'Reserved by the operating system.',
    shortcutWarningTerminal: 'Terminals and agent CLIs use this key; it will no longer reach them.',
    shortcutContextual: 'Contextual',
    shortcutToggleFullscreen: 'Toggle fullscreen',
    shortcutWindow: 'Window',
    snapEnabled: 'Snap enabled',
    terminal: 'Terminal',
    agents: 'Agents',
    terminalActivity: 'Terminal activity',
    terminalActivityDescription: 'Show or hide output counters. Terminal output does not request native attention.',
    timerNativeAttention: 'Timer native attention',
    timerNativeAttentionDescription: 'Allow this timer to request native attention when it completes.',
    themeAndActivity: 'Theme and activity',
    tileContentFontSize: 'Tile content font size',
    tiles: 'Tiles',
    updateAvailable: 'Update {{version}} found. Download will continue in the background.',
    updateChecking: 'Checking GitHub Releases for a newer version.',
    updateDiagnostics: 'Update diagnostics',
    updateDiagnosticsDescription: 'Store local update events to help investigate update failures.',
    updateDownloaded: 'Update {{version}} is ready. Restart Yira to install it.',
    updateDownloading: 'Downloading update.',
    updateDownloadingProgress: 'Downloading update ({{percent}}%).',
    updateStatusAvailable: 'AVAILABLE',
    updateStatusChecking: 'CHECKING',
    updateStatusDownloaded: 'DOWNLOADED',
    updateStatusDownloading: 'DOWNLOADING',
    updateStatusError: 'ERROR',
    updateStatusIdle: 'IDLE',
    updateStatusUnsupported: 'UNSUPPORTED',
    updateStatusUpToDate: 'UP TO DATE',
    updateUnsupported: 'Automatic updates are available only in installed builds.',
    updateUpToDate: 'You already have the latest published version.',
    updateUnable: 'Unable to check for updates right now.',
    updateWaiting: 'Check for updates manually or wait for the background check.',
    versionAndReleases: 'Version and releases',
    workspaceInternals: 'Workspace internals',
    theme: 'Theme',
    light: 'Light',
    dark: 'Dark',
    system: 'System',
  },
  dialogs: {
    closeDialog: 'Close dialog',
    confirmationRequired: 'Confirmation Required',
    inputRequired: 'Input Required',
    value: 'Value',
    persistedStateWarning: 'This action changes persisted workspace state.',
  },
  workspace: {
    general: 'General',
    terminal: 'Terminal',
    scripts: 'Commands',
    agents: 'Agents',
    sourceControl: 'Source Control',
    repository: 'Repository',
    selectRepositories: 'Select repositories',
    gitDiffEnabled: 'Count Git changes',
    gitDiffEnabledHelp: 'Shows lines added and removed for this workspace. Turn it off for folders like your home directory, where the repositories found are unrelated to this work.',
    noRepositoriesConfigured: 'No repositories configured',
    configureSourceControl: 'Configure Source Control',
    canvas: 'Canvas',
    grid: 'Grid',
    workspace: 'Workspace',
    workspaceName: 'Workspace name',
    workspaceSettings: 'Workspace Settings',
    workspaceType: 'Workspace type',
    rootFolder: 'Root folder',
    noFolderSelected: 'No folder selected',
    initialCommand: 'Initial command',
    optionalCommand: 'Optional command for new terminals',
    customScriptsHelp: 'Add workspace-specific commands to run beside package.json scripts.',
    noCustomScripts: 'No custom commands yet.',
    addCustomScript: 'Add command',
    customScriptName: 'Name',
    customScriptNamePlaceholder: 'Start development server',
    customScriptCommand: 'Command',
    customScriptCommandPlaceholder: 'npm run dev',
    removeCustomScript: 'Remove command',
    remoteTerminal: 'Remote terminal',
    saveWorkspace: 'Save Workspace',
    manageWorkspaces: 'Manage Workspaces',
    saveChanges: 'Save Changes',
    saving: 'Saving…',
    untitledWorkspace: 'Untitled Workspace',
    noRootFolder: 'No root folder',
    selectFolder: 'Select',
    clearFolder: 'Clear',
    remoteTerminalRequirements: 'Remote terminal requirements',
    remoteTerminalHelpTitle: 'Tailscale and SSH stay outside Yira',
    remoteTerminalHelpMessage: 'Use localhost with a local SSH server for the first test. For the notebook, install and sign in to Tailscale on both computers; the Linux notebook must run an SSH server and accept this user. Yira only starts the local SSH client; passwords, keys, host verification, and Tailnet permissions stay outside Yira.',
    hostTailscaleOrLocal: 'Host (Tailscale or local)',
    linuxUser: 'Linux user',
    sshPort: 'SSH port',
    wakeOnLan: 'Wake-on-LAN',
    wakeOnLanMacAddress: 'MAC address',
    wakeOnLanBroadcastAddress: 'Broadcast address',
    wakeOnLanUdpPort: 'UDP port',
    wakeOnLanInvalidMac: 'Enter a valid MAC address.',
    wakeOnLanInvalidBroadcast: 'Enter a valid IPv4 broadcast address.',
    terminalHistory: 'Workspace terminal history',
    agentProvider: 'Agent provider',
    agentProviders: 'Agent providers',
    noAgentProvider: 'No agent provider',
    agentProviderHelp: 'Choose one provider for this workspace. Its arguments stay saved when you switch providers.',
    claude: 'Claude',
    codex: 'Codex',
    agentProviderArgs: 'Arguments (one per line)',
    agentProviderArgsPlaceholder: '--model\nvalue',
    claudeUsageTitle: 'Claude usage data',
    claudeUsageDescription: 'Yira adds a managed status line to Claude Code settings (~/.claude/settings.json) to read the usage limits (5 hours and weekly), context, cost, changed lines, and model that Claude Code provides. It saves them locally in ~/.claude/statusline/. Nothing leaves this machine. If you already have a custom status line, it stays visible because Yira runs it after saving the data; disabling this restores it. This applies to new Claude Code sessions.',
    claudeUsageActive: 'Active',
    claudeUsageInactive: 'Not active',
    claudeUsageChainable: 'A custom status line is configured and will be preserved.',
    claudeUsageOutdated: 'Needs repair',
    claudeUsageError: 'Configuration error',
    claudeUsageLoading: 'Checking Claude Code configuration…',
    claudeUsageActivate: 'Activate',
    claudeUsageRepair: 'Repair',
    claudeUsageDeactivate: 'Deactivate',
    claudeUsageEnabledMessage: 'Claude usage capture is enabled.',
    claudeUsageDisabledMessage: 'Claude usage capture is disabled.',
    claudeUsageActionError: 'The Claude Code configuration could not be updated.',
    closeRemoteTerminalHelp: 'Close remote terminal help',
    gotIt: 'Got it',
    editWorkspace: 'Edit workspace',
    workspaceDraft: 'Workspace Draft',
    applyDraft: 'Apply Draft',
    saveChangesFailed: 'Could not save workspace changes',
    willRemove: 'Will remove',
    new: 'New',
    confirmRemovalByName: 'Type {{name}}',
    removeFromYira: 'Remove from Yira',
    undoRemoval: 'Undo removal',
    discardDraft: 'Discard draft',
    configure: 'Configure workspace',
    focus: 'Focus workspace',
    deactivate: 'Deactivate workspace',
    actions: 'Workspace actions',
    deactivateConfirmTitle: 'Deactivate {{name}}?',
    deactivateConfirmMessage: 'All terminals in this workspace will be closed, including running Claude or Codex sessions and any process started in them. Unsaved terminal work will be lost. The workspace stays in the list and you can open it again.',
    deactivateConfirm: 'Deactivate',
    deactivateWarning: 'Processes running in these terminals will be stopped.',
    gitDiffTooltip: 'Includes repositories at the workspace root, in its direct child folders, and those selected in settings. Net diff of pending commits and uncommitted changes since the common ancestor with the known remote reference (+{{additions}} −{{deletions}}). It may not represent the latest push.',
    gitDiffUnavailable: 'Git diff unavailable for this workspace.',
  },
  workspacePanel: {
    explorer: 'Explorer',
    agents: 'Agents',
    sourceControl: 'Source Control',
    mods: 'Mods',
    noModPanels: "No mod panels yet. Claude Code mods running in this workspace's terminals can publish panels here with the Yira mod kit.",
    terminalFallback: 'Terminal',
  },
  sourceControl: {
    noChanges: 'No changes',
    noCommits: 'No commits',
    unknownDate: 'Unknown date',
    noSubject: '(no subject)',
    commits: 'Commits',
    loadingHistory: 'Loading history…',
    loadHistoryError: 'Unable to load history: {{error}}',
    outgoing_one: '{{count}} to push',
    outgoing_other: '{{count}} to push',
    latestRemote: 'Latest remote',
    noRemoteComparison: 'No remote comparison available',
    latestLocal: 'Latest local',
    fetchRefs: 'Fetch refs',
    behind_one: '{{count}} behind',
    behind_other: '{{count}} behind',
    ahead_one: '{{count}} ahead',
    ahead_other: '{{count}} ahead',
    pullThenPush: 'Pull then push',
    requiresUpstream: '{{action}} requires an upstream branch',
    working: 'Working…',
    loading: 'Loading…',
    noBranch: 'No branch',
    loadingSourceControl: 'Loading source control…',
    notGitRepository: 'This workspace is not a Git repository.',
    retry: 'Retry',
    noUpstream: 'No upstream',
    stagedChanges: 'Staged Changes',
    changes: 'Changes',
    commitMessage: 'Commit message',
    commit: 'Commit',
    commitAndPush: 'Commit and push',
    retryOperation: 'Retry operation',
    openFile: 'Open file',
    openPath: 'Open {{path}}',
    noFiles: 'No files',
    stageFile: 'Stage file',
    unstageFile: 'Unstage file',
    stagePath: 'Stage {{path}}',
    unstagePath: 'Unstage {{path}}',
    stageFolder: 'Stage changes in {{path}}',
    unstageFolder: 'Unstage changes in {{path}}',
    discardFile: 'Discard changes',
    discardPath: 'Discard changes in {{path}}',
    discardAll: 'Discard all changes',
    discardFileTitle: 'Discard changes?',
    discardFileMessage: 'The changes in {{path}} will be lost.',
    discardDeleteFileMessage: 'The untracked file {{path}} will be deleted.',
    discardAllTitle: 'Discard all changes?',
    discardAllMessage: 'The unstaged changes in {{count}} files will be lost.',
    discardAllWithUntrackedMessage: 'The unstaged changes in {{count}} files will be lost and {{untracked}} untracked files will be deleted.',
    discardAllUntrackedMessage: '{{count}} untracked files will be deleted.',
    discardWarning: 'This action cannot be undone.',
    discardConfirm: 'Discard',
    loadStatusError: 'Unable to load source control status',
    loadHistoryErrorFallback: 'Unable to load commit history',
    onlyChanged: 'Only changed',
    listView: 'List view',
    treeView: 'Tree view',
    refreshAll: 'Refresh all',
    noChangedRepositories: 'No changed repositories',
    repositories: 'repositories',
    changed: 'changed',
    actionFetch: 'Fetch',
    actionSync: 'Sync',
    repositoriesSummary: 'Repositories ({{count}}) · {{changed}} changed',
    recentBranches: 'Recent',
    localBranches: 'Local',
    remoteBranches: 'Remote',
    createBranch: "Create branch '{{name}}'",
    createBranchFrom: 'Create branch from…',
    newBranchName: 'New branch name',
    newBranchNameFrom: 'New branch name from {{branch}}',
    branchSearchPlaceholder: 'Search branches…',
    worktreeInUse: 'in use in another worktree',
    openInBrowser: 'Open in browser',
    publishBranch: 'Publish branch',
    publishSetUpstream: 'push -u origin',
    agentsWorkingInRepository: 'Agents working in this repository',
    agentsInRepositoryMessage: 'There are {{count}} agent(s) with a terminal in this repository. Switching branches changes their files.',
    changeAnyway: 'Switch anyway',
    uncommittedChangesIn: 'Uncommitted changes in {{branch}}',
    changesSwitchQuestion: 'What should I do with the changes when switching to {{branch}}?',
    carryChanges: 'Carry changes',
    stashAndSwitch: 'Stash and switch',
    savedChangesInBranch: 'Changes saved in this branch',
    savedChangesMessage: 'There are changes (stash) saved when leaving {{branch}}. Apply them now?',
    applyChanges: 'Apply',
    abortOperation: 'Abort',
    abortOperationTitle: 'Abort operation?',
    abortOperationMessage: 'The changes from the in-progress operation will be discarded.',
    branchActions: 'Branch actions',
    continueAnyway: 'Continue anyway',
    continueDisabledReason: 'Resolve conflicts before continuing.',
    continueOperation: 'Continue',
    filesWithConflicts: '{{count}} file(s) with conflicts',
    noConflictsContinue: 'No conflicts left. You can continue.',
    mergeBadge: 'MERGE',
    mergeBranchInto: "Merge {{branch}} into {{current}}",
    mergeInProgress: 'Merge in progress',
    operationUncommittedMessage: 'There are uncommitted changes. Git may reject the operation if it touches the same files.',
    operationUncommittedTitle: 'Uncommitted changes',
    rebaseBadge: 'REBASE',
    rebaseCurrentOnto: "Rebase {{current}} onto {{branch}}",
    rebaseInProgress: 'Rebase in progress',
    rebaseOperation: 'Rebase',
    rebasePublishedMessage: '{{current}} is already on {{upstream}}. The rebase rewrites its commits and the next push will require force.',
    rebasePublishedTitle: 'Rebase a published branch',
  },
  tile: {
    terminal: 'Terminal',
    agent: 'Agent',
    note: 'Note',
    browser: 'Browser',
    timer: 'Timer',
    files: 'Files',
    board: 'Board',
    configure: 'Configure tile',
    focus: 'Focus tile',
    close: 'Close tile',
    detach: 'Detach tile',
    attach: 'Attach tile',
    newTerminal: 'New terminal',
    newAgent: 'New agent',
    newNote: 'New note',
    newBrowser: 'New browser',
    newTile: 'New tile',
    newTimer: 'New timer',
    newFiles: 'New files',
    tileSettings: 'Tile Settings',
    untitled: 'Untitled',
    notifications: 'Notifications',
  },
  timer: {
    start: 'Start',
    pause: 'Pause',
    reset: 'Reset',
    minutes: 'Minutes',
    resume: 'Resume',
    stop: 'Stop',
    done: 'Done',
    addFive: '+5 min',
    addMinute: 'Add one minute',
    subtractMinute: 'Subtract one minute',
    statusReady: 'TIMER',
    statusRunning: 'RUNNING',
    statusPaused: 'PAUSED',
    statusDone: 'DONE',
    durationMinutes: '{{count}} min',
    endsAt: 'Ends at {{time}}',
    pausedRemaining: 'Paused · {{count}} min left',
    finished: '{{count}} min session finished',
  },
  zen: {
    label: 'ZEN',
    toggle: 'Zen mode',
    toggleDescription: 'Other workspaces wait until the end',
    start: 'Start zen',
    stop: 'Stop zen',
    exit: 'Exit zen mode',
    waiting: '{{count}} waiting',
    summaryCompleted: 'ZEN SESSION FINISHED',
    summaryStopped: 'ZEN SESSION STOPPED',
    summaryEmpty: 'Nothing happened in other workspaces.',
    whileAway: 'WHILE YOU WERE IN ZEN',
    goTo: 'Go',
    back: 'Back to work',
    ago: '{{count}} min ago',
    justNow: 'just now',
    timer: 'Timer',
    openTimer: 'Zen timer',
    fullScreen: 'Back to full screen',
    fullScreenHint: 'Esc Esc leaves full screen',
    goToWorkspace: 'Go to workspace',
  },
  files: {
    actions: 'Actions',
    clearFilter: 'Clear filter',
    copiedRelativePath: 'Copied {{path}}',
    copiedCurrentPath: 'Copied current path',
    copyCurrentPath: 'Copy current path',
    copyRelativePath: 'Copy relative path',
    directory: 'Directory',
    emptyFolder: 'Empty folder',
    file: 'File',
    fileOperationFailed: 'File operation failed',
    filterFolder: 'Filter folder',
    folder: 'Folder',
    ignored: 'Ignored',
    itemCount_one: '{{visible}}/{{total}} item',
    itemCount_other: '{{visible}}/{{total}} items',
    loadingFiles: 'Loading files',
    name: 'Name',
    noMatches: 'No matches',
    noWorkspaceFolder: 'No workspace folder',
    noWorkspaceFolderMessage: 'Set a root folder in workspace settings to browse files here.',
    openFolder: 'Open folder',
    path: 'PATH',
    revealInExplorer: 'Reveal in Explorer',
    newFile: 'New file',
    newFolder: 'New folder',
    showHidden: 'Show hidden files',
    hideHidden: 'Hide hidden files',
    rename: 'Rename',
    copyPath: 'Copy path',
    moveToTrash: 'Move to trash',
    trashTitle: 'Move to trash',
    trashMessage: 'Move "{{name}}" to the trash?',
    trashConfirm: 'Move to trash',
    entryName: 'File or folder name',
    nameExists: 'A file or folder with that name already exists',
    nameMissing: 'The file or folder no longer exists',
    errorEmpty: 'Enter a name',
    errorInvalidSegment: 'The name contains an empty or invalid segment',
    errorInvalidCharacter: 'The name contains invalid characters',
    errorReservedName: 'That name is reserved by the system',
    errorTrailingDotOrSpace: 'The name cannot end with a dot or a space',
    errorTooLong: 'The name is too long',
    errorAbsolutePath: 'The name cannot be an absolute path',
    retry: 'Retry',
    size: 'Size',
    type: 'Type',
    editor: 'Editor',
    preview: 'Preview',
    markdownEdit: 'Edit Markdown',
    markdownSplit: 'Edit and preview Markdown',
    markdownPreview: 'View rendered Markdown',
    imageUnavailable: 'Image unavailable',
    saved: 'Saved',
    diffSideBySide: 'Side by side',
    diffInline: 'Inline',
    openDiffFile: 'Open file',
    diffLoading: 'Loading diff…',
    diffBinary: 'Binary files cannot be shown as text.',
    diffTooLarge: 'This file is too large to display.',
    diffNoChanges: 'No differences.',
    diffStaged: 'Staged',
    diffWorkingTree: 'Working Tree',
    dirty: 'Unsaved changes',
    conflict: 'Conflict',
    missing: 'This file no longer exists.',
    unsupported: 'This file cannot be edited as text.',
    reload: 'Reload',
    overwrite: 'Overwrite',
  },
  terminal: {
    shellProfiles: 'Shell Profiles',
    command: 'Command',
    optionalStartupCommand: 'Optional startup command',
    refreshTerminal: 'Refresh terminal',
    restart: 'Restart',
    sshConnectionClosed: 'SSH connection closed',
    reconnect: 'Reconnect',
    reconnecting: 'Reconnecting…',
    wakeOnLanPreparing: 'Preparing remote computer…',
    wakeOnLanPacketSent: 'Packet sent; waiting for response…',
    wakeOnLanHostOnline: 'Computer responding; waiting for SSH…',
    wakeOnLanSshReady: 'SSH ready; connecting…',
    wakeOnLanUnconfirmed: 'No response; activation not confirmed',
    searchPlaceholder: 'Find',
    searchNoResults: 'No results',
    searchPrevious: 'Previous match',
    searchNext: 'Next match',
    searchCaseSensitive: 'Match case',
    searchWholeWord: 'Whole word',
    searchRegex: 'Regular expression',
    searchClose: 'Close search',
  },
  canvas: {
    clearSelection: 'Clear Selection',
    showAll: 'Show All',
  },
  board: {
    addNote: 'Add note',
    approve: 'Approve',
    backlog: 'Backlog',
    boardView: 'Board View',
    close: 'Close board',
    history: 'History',
    newTask: 'New Task',
    open: 'Open board',
    reject: 'Reject',
    searchHistory: 'Search history',
    workspaceBoard: 'Workspace Board',
  },
  update: {
    downloading: 'Yira is downloading the new version in the background.',
    restartToInstall: 'Restart to install',
    restartToInstallMessage: 'Restart Yira to install the downloaded version.',
    dismissBanner: 'Dismiss update banner',
  },
  shortcuts: {
    focus: 'Focus',
    canvas: 'Canvas',
    grid: 'Grid',
    split: 'Split',
    toggleSidebar: 'Toggle sidebar',
  },
  ui: {
    boardType: 'TYPE',
    boardContext: 'CONTEXT',
    boardRelated: 'RELATED',
    addNote: 'Add note',
    deleteBacklogTask: 'Delete backlog task',
    copyMcpConfig: 'Copy MCP config command',
    newTask: 'New Task',
    searchHistory: 'Search history',
    back: 'Back',
    forward: 'Forward',
    reload: 'Reload',
    openExternally: 'Open externally',
    webSurface: 'Web Surface',
    createWorkspaceContent: 'Create a terminal, note, browser, timer, or workspace board.',
    moveTile: 'Move tile',
    resizeSplit: 'Resize split',
    color: 'Color',
    loadingNote: 'Loading note...',
    noteUntitled: 'Untitled',
    noteEdited: 'Edited {{time}}',
    noteWordCount_one: '{{count}} word',
    noteWordCount_other: '{{count}} words',
    rawState: 'Raw State',
    applyJson: 'Apply JSON',
    noItemsOpen: 'No items open',
    configureTile: 'Configure tile',
    focusTile: 'Focus tile',
    closeTile: 'Close tile',
    detachTile: 'Detach tile',
    attachTile: 'Attach tile',
    hours: 'Hours',
    seconds: 'Seconds',
    loadDuration: 'Load duration',
    startTimer: 'Start timer',
    stopTimer: 'Stop timer',
    resetTimer: 'Reset timer',
    unableToLoadDirectory: 'Unable to load directory',
    searchWorkspaceFiles: 'Search workspace files',
    searchFiles: 'Search files',
    closeSearch: 'Close search',
    typeToSearchFiles: 'Type to search files',
    searching: 'Searching…',
    noFilesFound: 'No files found',
    emptyFolder: 'Empty folder',
    shellProfiles: 'Shell Profiles',
    noteType: 'Note Type',
    updates: 'Updates',
    dismissUpdateBanner: 'Dismiss update banner',
    noteSuffix: 'NOTE',
    closedTasks_one: '{{count}} closed task',
    closedTasks_other: '{{count}} closed tasks',
    taskCount_one: '{{count}} task',
    taskCount_other: '{{count}} tasks',
    taskFallback: 'Task',
    boardBacklog: 'Backlog',
    boardReady: 'Ready',
    boardInProgress: 'In Progress',
    boardReview: 'Review',
    boardDone: 'Done',
    empty: '[ EMPTY ]',
    tileUnavailable: '[ TILE UNAVAILABLE ]',
    loadingTile: '[ LOADING TILE ]',
    emptyGrid: '[ EMPTY GRID ]',
    newTerminal: 'New Terminal',
    newBrowser: 'New Browser',
    newTimer: 'New Timer',
    newNote: 'New Note',
    editAction: 'Edit',
    renameAction: 'Rename',
    duplicateAction: 'Duplicate',
    refreshAction: 'Refresh',
    muteActivity: 'Mute Activity',
    unmuteActivity: 'Unmute Activity',
    muteNotifications: 'Mute Notifications',
    unmuteNotifications: 'Unmute Notifications',
    lock: 'Lock',
    unlock: 'Unlock',
    openMarkdownTile: 'Open in Markdown tile',
    openFileTile: 'Open in file tile',
    copyPath: 'Copy path',
    openBrowserTile: 'Open in Browser tile',
    copyUrl: 'Copy URL',
    copyText: 'Copy',
    cut: 'Cut',
    paste: 'Paste',
    selectAll: 'Select All',
    sendToPrompt: 'Send to new prompt',
    gridFull: 'Grid is full',
    gridFullMessage: 'Grid workspaces can contain at most {{count}} tiles.',
    refreshTerminal: 'Refresh terminal',
    refreshTerminalMessage: 'Refresh "{{label}}"? This restarts the terminal and stops any running process in that session.',
    refreshBrowser: 'Refresh browser tile',
    refreshBrowserMessage: 'Refresh "{{label}}"? This reloads the current web surface.',
    refreshNote: 'Refresh note tile',
    refreshNoteMessage: 'Refresh "{{label}}"? This reloads the note from saved state and may discard recent unsaved changes.',
    refreshTile: 'Refresh tile',
    refreshTileMessage: 'Refresh "{{label}}"? This reloads the surface from saved state and may discard recent unsaved changes.',
    captureTaskTitle: 'Capture the task title.',
    captureWork: 'Capture the work to be done.',
    title: 'Title',
    task: 'Task',
    deleteTask: 'Delete task',
    deleteTaskMessage: 'Delete "{{title}}" from Backlog?',
    rejectTask: 'Reject task',
    rejectTaskMessage: 'Explain why "{{title}}" is returning to In Progress.',
    requiredNote: 'Required note',
    show: 'Show',
    updateReady: 'Update {{version}} is ready',
    restartUpdateMessage: 'Restart Yira to install the downloaded version.',
    downloadingUpdate: 'Downloading update {{version}}',
    updateFound: 'Update {{version}} found',
    noteEditMode: 'Edit',
    notePreviewMode: 'Preview',
    noteSplitMode: 'Split',
    tileTypeFile: 'File',
    yiraTile: 'Yira Tile',
    tileComingSoon: '{{tile}} coming soon',
    saveTile: 'Save {{tile}}',
    keepRunning: 'Keep Running',
    keepCurrent: 'Keep Current',
    keepEditing: 'Keep Editing',
    keepTask: 'Keep Task',
    remove: 'Remove',
    updateProgress: '{{percent}}% completed in the background.',
    downloadingUpdateUnknown: 'Downloading update',
    updateFoundUnknown: 'Update found',
    editTile: 'Edit {{tile}}',
    remoteSsh: 'Remote SSH',
    configureRemoteTerminalFirst: 'Configure Remote terminal in Workspace Settings first',
    opensshMissing: 'OpenSSH client is missing on this computer',
    createSshTerminal: 'Create a terminal connected through SSH',
    configureStatus: '[ CONFIGURE ]',
    opensshMissingStatus: '[ OPENSSH MISSING ]',
    usage: 'usage',
    unavailable: 'unavailable',
    resetUnavailable: 'reset unavailable',
    usageResets: 'resets {{date}}',
    fiveHourShort: '5 h',
    weeklyShort: 'wk.',
    providerAgent: '{{provider}} agent',
    downloadingUpdateMessage: 'The update is downloading in the background.',
    lockedStatus: '[ LOCKED ]',
    unlockedStatus: '[ UNLOCKED ]',
    errorStatus: '[ ERROR ]',
    richStatus: '[ RICH ]',
    markdownStatus: '[ MARKDOWN ]',
    taskDetails: 'Task Details',
    createTask: 'Create Task',
    thisTile: 'this tile',
    closeTileMessage: 'Close "{{label}}"? Any running session or unsaved surface state may be lost.',
    keepOpen: 'Keep Open',
    ready: 'Ready',
    missing: 'Missing',
    richNote: 'Rich Note',
    markdownNote: 'Markdown Note',
    command: 'Command',
    optionalStartupCommand: 'Optional startup command',
    toggleZoom: 'Toggle zoom 100%',
    focusReading: 'Focus · reading',
  },
}

const es: TranslationResources = {
  common: {
    add: 'Añadir',
    apply: 'Aplicar',
    back: 'Atrás',
    cancel: 'Cancelar',
    close: 'Cerrar',
    confirm: 'Confirmar',
    continue: 'Continuar',
    create: 'Crear',
    delete: 'Eliminar',
    edit: 'Editar',
    error: 'Error',
    loading: 'Cargando…',
    name: 'Nombre',
    none: 'Ninguno',
    open: 'Abrir',
    refresh: 'Actualizar',
    remove: 'Quitar',
    save: 'Guardar',
    search: 'Buscar',
    settings: 'Configuración',
    tileCount_one: '{{count}} panel',
    tileCount_other: '{{count}} paneles',
  },
  app: {
    welcome: 'Bienvenido a {{name}}',
    activeSurfaces: 'Superficies activas',
    createFirstWorkspace: 'Crea tu primer espacio de trabajo',
    emptyWorkspace: 'Crea una terminal, nota, navegador, temporizador, panel de archivos o tablero del espacio de trabajo.',
    firstWorkspaceSetup: 'Configuración del primer espacio de trabajo',
    newWorkspace: 'Nuevo espacio de trabajo',
    openFolder: 'Abrir carpeta',
    manageWorkspaces: 'Administrar espacios de trabajo',
    crashTitle: 'Algo salió mal',
    crashDescription: 'La ventana tuvo un error inesperado. Las terminales y los agentes siguen corriendo en segundo plano; al recargar la ventana se vuelve a conectar a ellos.',
    crashDetails: 'Detalle del error',
    crashCopy: 'Copiar detalle',
    crashReload: 'Recargar ventana',
  },
  sidebar: {
    workspaces: 'Espacios de trabajo',
    workspaceCount_one: '{{count}} espacio de trabajo',
    workspaceCount_other: '{{count}} espacios de trabajo',
    emptyWorkspaces: 'Crea un espacio de trabajo para verlo aquí.',
    workspaceActions: 'Acciones del espacio de trabajo',
    collapse: 'Contraer barra lateral',
    open: 'Abrir barra lateral',
    home: 'Inicio',
    noActiveWorkspaces: 'Ningún workspace activo',
  },
  workspaceSwitcher: {
    label: 'Cambiar de workspace',
    allWorkspaces: 'Todos los workspaces',
    waitingElsewhere_one: '{{count}} agente esperando en otro workspace',
    waitingElsewhere_other: '{{count}} agentes esperando en otros workspaces',
    failedElsewhere_one: '{{count}} agente con error en otro workspace',
    failedElsewhere_other: '{{count}} agentes con error en otros workspaces',
  },
  workspaceHome: {
    title: '¿Con qué vas a trabajar?',
    subtitle: 'Retoma un espacio de trabajo o crea uno nuevo.',
    newProject: 'Nuevo proyecto',
    newProjectDescription: 'Configura un espacio de trabajo para empezar.',
    searchPlaceholder: 'Buscar workspaces',
    noResults: 'Ningún workspace coincide con la búsqueda.',
    active: 'Activo',
    lastUsedMinute_one: 'hace {{count}} minuto',
    lastUsedMinute_other: 'hace {{count}} minutos',
    lastUsedHour_one: 'hace {{count}} hora',
    lastUsedHour_other: 'hace {{count}} horas',
    lastUsedDay_one: 'hace {{count}} día',
    lastUsedDay_other: 'hace {{count}} días',
    lastUsedWeek_one: 'hace {{count}} semana',
    lastUsedWeek_other: 'hace {{count}} semanas',
  },
  workspaceAgents: {
    statusWaiting: 'Esperando respuesta',
    statusReady: 'Terminado',
    statusFailed: 'Falló',
    statusWorking: 'Trabajando',
    actions: 'Acciones del agente',
    pin: 'Fijar arriba',
    unpin: 'Dejar de fijar',
    waitingCount_one: '{{count}} esperando',
    waitingCount_other: '{{count}} esperando',
    failedCount_one: '{{count}} con error',
    failedCount_other: '{{count}} con error',
    readyCount_one: '{{count}} listo',
    readyCount_other: '{{count}} listos',
    workingCount_one: '{{count}} trabajando',
    workingCount_other: '{{count}} trabajando',
  },
  activity: {
    activity: 'Actividad',
    openWorkspace: 'Abrir espacio de trabajo',
    goToTerminal: 'Ir a la terminal',
    emptyTitle: 'Sin espacios de trabajo activos',
    emptyMessage: 'Abre un espacio de trabajo para verlo aquí. Solo aparecen los visitados en esta sesión.',
    terminals_one: '{{count}} terminal',
    terminals_other: '{{count}} terminales',
    workingCount: '{{count}} trabajando',
    noAgentsRunning: 'Sin agentes en ejecución',
    statusActive: 'Terminales activas',
    statusUnread: 'Salida sin revisar',
    statusIdle: 'Sin actividad',
    agents: 'Agentes',
    windowFiveHour: 'Ventana 5 h',
    windowWeekly: 'Semanal',
    tokensToday: 'Tokens hoy',
    sessionsToday: 'Sesiones hoy',
    topModel: 'Modelo más usado',
    credits: 'Créditos',
    limitReached: 'Límite alcanzado',
    recentSessions: 'Sesiones recientes',
    noUsageData: 'Sin datos de usage',
    noTodayData: 'Sin datos de hoy',
    noData: 'Sin datos',
    projection: 'Proyección',
    beforeReset: 'antes del reset',
    atReset: 'al reset',
    hourlyTokens: 'Tokens por hora',
    linesAdded: 'Líneas añadidas',
    linesRemoved: 'Líneas eliminadas',
    showDetails: 'Mostrar detalle',
    hideDetails: 'Ocultar detalle',
    noCredits: 'Sin créditos',
    unlimitedCredits: 'Ilimitados',
    no: 'No',
    context: 'Contexto',
    noAgentsEnabled: 'No hay agentes activados',
    enableAgentsHint: 'Activa un agente en Configuración › Agentes para ver su uso aquí.',
    all: 'Todos',
    updatedAt: 'Actualizado {{time}}',
    indexing: 'Indexando historial…',
    workspaces: 'Espacios de trabajo',
    totalTokens: 'Tokens totales',
    sessionsSub: '{{count}} sesiones',
    inputOutput: 'Entrada + salida',
    noCache: 'sin caché',
    cacheHit: 'Uso de caché',
    sessions: 'Sesiones',
    withoutSubagents: 'sin subagentes',
    lines: 'Líneas +/−',
    claudeOnly: 'solo lo reporta Claude',
    topWorkspace: 'Espacio más activo',
    workspaceTokens: 'tokens por espacio',
    tokensPerHour: 'Tokens por hora',
    tokensPerDay: 'Tokens por día',
    planLimits: 'Límites del plan',
    byWorkspace: 'Por espacio',
    byModel: 'Por modelo',
    tokenMix: 'Mezcla de tokens',
    period: { today: 'Hoy', '7d': '7 días', '30d': '30 días' },
    noPeriodData: 'Sin datos en este período',
    agentFilter: 'Filtro de agente',
    periodFilter: 'Filtro de período',
    cacheReadAmount: '{{count}} leídos de caché',
    requests: 'Requests',
    requestsSub: 'Incluye subagentes',
    requestsValue: '{{value}} req',
    byAgent: 'Por agente',
    token: { cacheRead: 'Lectura de caché', cacheWrite: 'Escritura de caché', input: 'Entrada', output: 'Salida', cached: 'En caché', reasoning: 'Razonamiento' },
  },
  scripts: {
    title: 'Scripts',
    packageJson: 'package.json',
    customCommands: 'Comandos propios',
    moreScripts: 'Más scripts ({{count}})',
    editCommands: 'Editar comandos…',
    addCommand: 'Agregar comando…',
    otherProcesses: 'Otros procesos',
    running: 'En ejecución',
    exited: 'Finalizado',
    exitCode: 'Finalizó con código {{code}}',
    noPackageScripts: 'No se encontraron scripts en package.json para este espacio de trabajo.',
    commandPlaceholder: 'Ejecutar un comando, ej. git pull',
    commandInputLabel: 'Ejecutar un comando puntual en este espacio de trabajo',
    recentCommands: 'Comandos recientes',
    dismissCommand: 'Descartar',
    saveCommand: 'Guardar comando',
    runScript: 'Ejecutar script',
    stopScript: 'Detener script',
    showOutput: 'Mostrar salida',
    hideOutput: 'Ocultar salida',
    output: 'Salida',
    restart: 'Reiniciar',
    closeOutput: 'Cerrar salida',
    outputUnavailable: 'La salida no está disponible.',
    runFailed: 'No se pudo ejecutar este script.',
    stopFailed: 'No se pudo detener este script.',
    saveFailed: 'No se pudo guardar este comando.',
  },
  terminalActivity: {
    'needs-input': 'Requiere intervención',
    working: 'Trabajando',
    unread: 'Actividad sin revisar',
    output: 'Terminales activas',
    done: 'Actividad finalizada',
    error: 'Falló',
    idle: 'Sin actividad detectada',
    exited: 'Finalizada',
    summary: '{{working}} trabajando; {{needsInput}} requieren intervención; {{error}} con error; {{done}} finalizados; {{unread}} eventos de salida sin revisar; {{recentOutput}} terminales con salida reciente',
  },
  agentsView: {
    title: 'Agentes',
    worktreeKeptTitle: 'Worktree conservado',
    worktreeKeptMessage: 'El worktree tiene cambios y se conservó en {{path}}.',
    worktreePathUnavailable: 'una ruta desconocida',
    closeSessionErrorTitle: 'No se pudo cerrar la sesión del agente',
    closeActiveSessionTitle: '¿Cerrar la sesión del agente?',
    closeWorkingSessionMessage: 'El agente sigue trabajando. Cerrar la sesión lo interrumpe.',
    closeNeedsInputSessionMessage: 'El agente no terminó y está esperando tu respuesta. Cerrar la sesión lo detiene.',
    emptyTitle: 'No hay sesiones de agentes en esta vista',
    emptyDescription: 'Inicia una sesión para ver aquí su terminal en vivo.',
    newAgentSession: 'Nueva sesión de agente',
    agentSession: 'Sesión de agente',
    unknownTitle: 'Sesión sin título',
    closeSession: 'Cerrar sesión',
    maximizeSession: 'Maximizar sesión',
    temporaryBadgeTitle: 'Sesión temporal de agente. Se cierra con el agente y no se guarda con el workspace.',
    pinSession: 'Fijar como tile de agente',
    pinSessionWorktreeDisabled: 'Las sesiones en un worktree no se pueden fijar como tile',
    pinSessionTitle: '¿Fijar la sesión como tile de agente?',
    pinSessionMessage: 'La sesión queda donde está y pasa a ser un tile de agente guardado con el workspace. El agente sigue corriendo y no se reinicia. Al cerrar el tile se termina el agente.',
    pinSessionConfirm: 'Fijar',
    pinSessionErrorTitle: 'No se pudo mover la sesión del agente',
    statusWorking: 'Trabajando',
    statusNeedsInput: 'Requiere intervención',
    statusDone: 'Terminada',
    statusExited: 'Finalizada',
    exitedMessage: 'La sesión terminó',
    provider: 'Proveedor',
    claude: 'Claude',
    codex: 'Codex',
    workspace: 'Espacio de trabajo',
    unnamedWorkspace: 'Espacio de trabajo sin nombre',
    noUsableWorkspace: 'Ningún espacio de trabajo tiene un agente habilitado.',
    closeDialog: 'Cerrar diálogo',
    prompt: 'Instrucción (opcional)',
    promptPlaceholder: 'Describe qué quieres que haga el agente o déjalo vacío. Enter inicia la sesión; Shift+Enter agrega una línea.',
    bot: 'Bot',
    noBot: 'Sin bot',
    providerSetByBot: 'lo define el bot',
    botPromptPlaceholder: 'Instrucción para {{name}} (opcional)',
    worktree: 'Worktree',
    removePromptImage: 'Quitar imagen',
    promptImageAlt: 'Imagen adjunta',
    promptImageAttachError: 'No se pudo adjuntar la imagen.',
    promptImageLimit: 'Puedes adjuntar hasta 10 imágenes.',
    promptImageTooLarge: 'Cada imagen debe pesar 10 MB o menos.',
    promptTooLong: 'El prompt tiene {{length}} caracteres. El límite es {{max}}.',
    promptInvalidCharacters: 'El prompt tiene caracteres de control, como códigos de color copiados de una terminal. Quítalos para iniciar la sesión.',
    worktreeDescription: 'Ejecutar en un worktree de Git',
    worktreeNone: 'Sin worktree',
    worktreeSearch: 'Buscar rama o módulo',
    worktreeWorkspaceFolder: 'Carpeta del workspace',
    worktreeNew: 'Nuevo worktree',
    worktreeNewDescription: 'Rama nueva en los módulos que elijas',
    worktreeNewCount_one: 'Nuevo worktree · {{count}} módulo',
    worktreeNewCount_other: 'Nuevo worktree · {{count}} módulos',
    worktreeModules_one: '{{count}} módulo',
    worktreeModules_other: '{{count}} módulos',
    worktreeExisting: 'Worktrees existentes',
    worktreeLoading: 'Buscando worktrees…',
    worktreeLoadError: 'No se pudieron listar los worktrees',
    worktreeNoneFound: 'No hay worktrees existentes',
    worktreeNoMatches: 'Ningún worktree coincide con la búsqueda',
    worktreeCreatedByYira: 'Creado por Yira',
    worktreeNoSharedFolder: 'Sin carpeta común: elige un módulo',
    worktreeDetached: 'Sin rama, en {{head}}',
    worktreeMissing: 'Carpeta no encontrada',
    worktreeClean: 'Limpio',
    worktreeChanges_one: '{{count}} cambio',
    worktreeChanges_other: '{{count}} cambios',
    worktreeSessions_one: '{{count}} sesión',
    worktreeSessions_other: '{{count}} sesiones',
    worktreeSummaryNew: 'Crea una rama nueva en {{modules}} dentro de {{path}}. Al cerrar la sesión, se borra si no tiene cambios ni commits.',
    worktreeName: 'Nombre',
    worktreeNamePlaceholder: 'Opcional: se genera si queda vacío',
    worktreeNameInvalid: 'Git no acepta ese nombre de rama. Usa letras, números, ".", "_", "-" y "/", y empieza con letra o número.',
    worktreeSummaryNewNamed: 'Crea la rama {{branch}} en {{modules}}, en la carpeta {{folder}} dentro de {{path}}. Al cerrar la sesión, se borra si no tiene cambios ni commits.',
    worktreeSummaryNewEmpty: 'Elige al menos un módulo.',
    worktreeSummaryExisting: 'Arranca en {{path}} y trabaja en {{modules}}. Yira conserva este worktree al cerrar la sesión.',
    worktreeKeptSharedMessage: 'Otra sesión sigue usando este worktree, así que se conservó en {{path}}.',
    createSession: 'Crear sesión',
    creatingSession: 'Creando sesión…',
    shortcutLabel: 'Atajo: {{shortcut}}',
  },
  agentAlert: {
    completed: 'Terminó',
    failed: 'Falló',
    input: 'Necesita tu respuesta',
    permission: 'Pide permiso',
  },
  commandPalette: {
    title: 'Paleta',
    placeholder: 'Buscar sesiones, workspaces, acciones o archivos…',
    actionsPlaceholder: 'Filtrar acciones…',
    newSession: 'Nueva sesión de agente',
    newSessionWithPrompt: 'Nueva sesión con «{{prompt}}» como prompt',
    lastUsed: 'última',
    current: 'actual',
    sectionAttention: 'Necesitan atención',
    sectionRecent: 'Recientes',
    sectionActive: 'Activos',
    sectionSessions: 'Sesiones',
    sectionWorkspaces: 'Workspaces',
    sectionActions: 'Acciones',
    sectionFiles: 'Archivos',
    showMore: 'Ver {{count}} más',
    noResults: 'Sin resultados para «{{query}}»',
    footerMove: 'mover',
    footerOpen: 'abrir',
    footerSplit: 'abrir en split',
    footerActions: 'acciones de la sesión',
    footerClose: 'cerrar',
    footerRun: 'ejecutar',
    footerBack: 'volver',
    prefixActions: 'acciones',
    prefixSessions: 'sesiones',
    prefixWorkspaces: 'workspaces',
    prefixFiles: 'archivos',
    providerClaude: 'Claude',
    providerCodex: 'Codex',
    dialogLabel: 'Paleta de comandos',
    back: 'Volver a la paleta',
    sessionOpen: 'Abrir',
    sessionOpenSplit: 'Abrir en Split',
    sessionPin: 'Fijar como tile',
    sessionCopyBranch: 'Copiar nombre de la rama',
    sessionClose: 'Cerrar sesión',
    actionViewFocus: 'Vista Focus',
    actionViewSplit: 'Vista Split',
    actionViewGrid: 'Vista Grid',
    actionViewCanvas: 'Vista Canvas',
    actionOpenHome: 'Abrir inicio',
    actionNewTerminal: 'Nueva terminal',
    actionNewAgentTile: 'Nuevo agente en tile',
    actionNewNote: 'Nueva nota',
    actionNewBrowser: 'Nuevo navegador',
    actionToggleSidebar: 'Mostrar u ocultar la barra lateral',
    actionToggleWorkspacePanel: 'Mostrar u ocultar el panel del workspace',
    actionOpenSettings: 'Abrir configuración',
    actionRunScript: 'Ejecutar {{name}}',
  },
  agents: {
    title: 'Agentes',
    unconfigured: 'Elige un proveedor de agente en este espacio de trabajo para ver sus sesiones e historial.',
    configureWorkspace: 'Configurar espacio de trabajo',
    running: 'Sesiones activas',
    noRunning: 'No hay sesiones de agentes activas',
    history: 'Historial',
    loadHistory: 'Cargar historial',
    refreshHistory: 'Actualizar historial',
    searchPlaceholder: 'Buscar título o vista previa',
    idleHistory: 'El historial se carga bajo demanda.',
    loadingHistory: 'Cargando historial local…',
    historyError: 'No se pudo cargar el historial local.',
    noHistory: 'No se encontró historial de agentes.',
    noSearchResults: 'Ningún historial coincide con esta búsqueda.',
    previousPage: 'Anterior',
    nextPage: 'Siguiente',
    historyPage: 'Página {{page}}',
    resumeInTile: 'Reanudar en un tile de agente',
    resumeInAgentsView: 'Reanudar en la vista de agentes',
    viewConversation: 'Ver conversación',
    conversationTitle: 'Conversación',
    loadingConversation: 'Cargando conversación…',
    conversationError: 'No se pudo cargar esta conversación.',
    conversationNotFound: 'No se encontró esta conversación.',
    conversationEmpty: 'Esta conversación no tiene entradas.',
    loadEarlier: 'Cargar anteriores',
    entries: '{{count}} entradas',
    truncatedEntry: 'Esta entrada se acortó.',
    closeConversation: 'Cerrar conversación',
    you: 'Tú',
    agent: 'Agente',
    claude: 'Claude',
    codex: 'Codex',
    resumeError: 'No se pudo reanudar esta sesión de agente.',
    unknownTitle: 'Sesión sin título',
    unknownDate: 'Fecha desconocida',
    cwdUnavailable: 'cwd no disponible',
    model: 'Modelo',
    messages: 'Mensajes',
    started: 'Inicio',
    lastActivity: 'Última actividad',
  },
  bots: {
    title: 'Bots',
    listLabel: 'Bots',
    newBot: 'Nuevo bot',
    newBotDraft: 'Nuevo bot',
    emptyTitle: 'Todavía no hay bots',
    emptyDescription: 'Un bot es una sesión de agente preconfigurada: un rol, un proveedor y un modelo que se inicia con una sola elección.',
    unsavedBadge: 'Sin guardar',
    identity: 'Identidad',
    name: 'Nombre',
    namePlaceholder: 'Nombre del bot',
    icon: 'Icono',
    color: 'Color',
    preview: 'Vista previa',
    agent: 'Agente',
    provider: 'Proveedor',
    providerDisabled: 'Proveedor deshabilitado en Ajustes › Agentes',
    model: 'Modelo',
    modelPlaceholder: 'Predeterminado del CLI',
    modelHelp: 'Alias o nombre completo, por ejemplo sonnet u opus. Vacío usa el del CLI.',
    modelInvalid: 'Usa solo letras, números y los caracteres . _ : - [ ] (hasta 64).',
    purpose: 'Para qué sirve',
    purposePlaceholder: 'Descripción breve de lo que hace este bot',
    purposeHelp: 'Se muestra al elegir el bot al crear una sesión.',
    role: 'Rol',
    rolePlaceholder: 'Instrucciones para el agente',
    roleHelp: 'Se agrega a las instrucciones de sistema del agente cada vez que inicia una sesión con este bot.',
    workspaces: 'Workspaces',
    workspacesAll: 'Todos los workspaces',
    workspacesSelected: 'Solo estos',
    workspacesHelp: 'El bot solo aparece y corre en estos workspaces.',
    workspacesNone: 'No hay workspaces disponibles.',
    workspaceUnnamed: 'Sin nombre',
    yiraTools: 'Herramientas de Yira',
    yiraToolsNote: 'Las herramientas se aplican a las sesiones nuevas de este bot.',
    toolLabels: {
      sessions_search: 'Buscar sesiones anteriores',
      session_read: 'Leer sesiones',
      session_open: 'Abrir sesiones',
      session_create: 'Iniciar sesiones',
      bots_call: 'Llamar a otros bots',
    },
    toolHelps: {
      sessions_search: 'Encuentra sesiones pasadas de Claude y Codex por lo que se dijo en ellas.',
      session_read: 'Lee los mensajes de una sesión que encontró.',
      session_open: 'Reabre una sesión pasada en un tile nuevo, o la muestra si está en ejecución.',
      session_create: 'Inicia una sesión nueva con un mensaje de traspaso.',
      bots_call: 'Inicia un bot que permite ser llamado, tras tu confirmación.',
    },
    callable: 'Otros bots pueden llamar a este bot',
    callableHelp: 'Aparece en bots_list para los bots con “Llamar a otros bots”.',
    callConfirmTitle: '{{caller}} quiere iniciar {{target}}',
    callConfirmPrompt: 'Mensaje que recibirá',
    callConfirmNotice: 'Se inicia una sesión nueva de {{target}} en este workspace. Aparece en la barra lateral.',
    callConfirmDecline: 'Rechazar',
    callConfirmAllow: 'Permitir',
    counter:'{{current}} / {{max}}',
    save: 'Guardar bot',
    saving: 'Guardando…',
    discard: 'Descartar cambios',
    delete: 'Borrar bot',
    confirmDelete: 'Confirmar borrado',
    cancel: 'Cancelar',
    deleteFailed: 'No se pudo borrar el bot.',
    saveFailed: 'No se pudo guardar el bot.',
    icons: {
      history: 'Historial',
      eye: 'Ojo',
      activity: 'Actividad',
      book: 'Libro',
      bug: 'Bicho',
      search: 'Búsqueda',
      shield: 'Escudo',
      sparkles: 'Destellos',
      wrench: 'Llave',
      message: 'Mensaje',
    },
    colors: {
      amber: 'Ámbar',
      violet: 'Violeta',
      lime: 'Lima',
      sky: 'Celeste',
      rose: 'Rosa',
      emerald: 'Esmeralda',
      orange: 'Naranja',
      slate: 'Pizarra',
    },
    routines: {
      title: 'Rutinas',
      newRoutine: 'Nueva rutina',
      note: 'Las rutinas corren sólo mientras Yira está abierta. Las ejecuciones perdidas con Yira cerrada se convierten en una sola al abrirla.',
      empty: 'Aún no hay rutinas. Una rutina abre sola una sesión nueva de este bot.',
      paused: 'En pausa tras fallos repetidos',
      enabled: 'Activada',
      runNow: 'Ejecutar ahora',
      edit: 'Editar',
      delete: 'Borrar',
      confirmDelete: 'Confirmar borrado',
      cancel: 'Cancelar',
      save: 'Guardar rutina',
      saving: 'Guardando…',
      saveFailed: 'No se pudo guardar la rutina.',
      deleteFailed: 'No se pudo borrar la rutina.',
      runStarted: 'Iniciada',
      runSkipped: 'Omitida: la ejecución anterior sigue abierta',
      runNoUpdate: 'Sin novedades',
      runReported: 'Abrió una sesión',
      runFailed: 'La ejecución falló.',
      workspaceMissing: 'Workspace eliminado',
      name: 'Nombre',
      namePlaceholder: 'Resumen de la mañana',
      workspace: 'Workspace',
      workspaceChoose: 'Elige un workspace',
      noWorkspaces: 'Este bot no está activado en ningún workspace. Actívalo primero en Workspaces.',
      instruction: 'Instrucción',
      instructionPlaceholder: 'Resume los commits de ayer',
      instructionHelp: 'Describe una sola ejecución. No incluyas el horario (escribe “resume los commits de ayer”, no “cada mañana resume…”). Si el bot responde NO_UPDATE, la sesión se cierra en silencio.',
      when: 'Cuándo',
      whenManual: 'Sólo manual',
      whenDaily: 'A una hora',
      whenInterval: 'Cada',
      time: 'Hora',
      days: 'Días',
      daysHelp: 'Sin días elegidos significa todos los días.',
      presetEveryDay: 'Todos los días',
      presetWeekdays: 'Días hábiles',
      every: 'Cada',
      unit: 'Unidad',
      unitMinutes: 'minutos',
      unitHours: 'horas',
      intervalHelp: 'Mínimo {{minutes}} minutos.',
      intervalInvalid: 'Ingresa un número entero, mínimo {{minutes}} minutos.',
      scheduleManual: 'Sólo manual',
      scheduleEveryDay: 'Todos los días a las {{time}}',
      scheduleWeekdays: 'Días hábiles a las {{time}}',
      scheduleDays: '{{days}} a las {{time}}',
      scheduleEveryMinutes_one: 'Cada minuto',
      scheduleEveryMinutes_other: 'Cada {{count}} minutos',
      scheduleEveryHours_one: 'Cada hora',
      scheduleEveryHours_other: 'Cada {{count}} horas',
      agoNow: 'recién',
      agoMinutes: 'hace {{count}} min',
      agoHours: 'hace {{count}} h',
      agoDays: 'hace {{count}} d',
      neverRun: 'Nunca ejecutada',
      lastRun: 'Última ejecución {{ago}}',
      lastRunWithOutcome: 'Última ejecución {{ago}} · {{outcome}}',
      outcomeStarted: 'en curso',
      outcomeNoUpdate: 'sin novedades',
      outcomeReported: 'abrió una sesión',
      outcomeSkipped: 'omitida, la anterior sigue abierta',
      outcomeFailed: 'falló: {{error}}',
      nextSoon: 'Próxima: pronto',
      nextInMinutes: 'Próxima: en {{count}} min',
      nextToday: 'Próxima: hoy {{time}}',
      nextTomorrow: 'Próxima: mañana {{time}}',
      nextDay: 'Próxima: {{day}} {{time}}',
      weekdays: { mon: 'Lun', tue: 'Mar', wed: 'Mié', thu: 'Jue', fri: 'Vie', sat: 'Sáb', sun: 'Dom' },
      weekdayNames: {
        mon: 'Lunes',
        tue: 'Martes',
        wed: 'Miércoles',
        thu: 'Jueves',
        fri: 'Viernes',
        sat: 'Sábado',
        sun: 'Domingo',
      },
      dayLetters: { mon: 'L', tue: 'M', wed: 'X', thu: 'J', fri: 'V', sat: 'S', sun: 'D' },
    },
  },
  settings: {
    pageTitle: 'Configuración',
    saved: 'Guardado',
    saveFailed: 'No se pudieron guardar los ajustes.',
    bots: 'Bots',
    agentAlerts: 'Alertas de agentes',
    agentAlertsDescription: 'Muestra alertas semánticas de finalización e intervención de Codex y Claude.',
    desktopAlerts: 'Notificaciones de escritorio',
    desktopAlertsDescription: 'Muestra una notificación del sistema y reproduce un sonido cuando un agente termina o necesita respuesta mientras Yira está en segundo plano. Al hacer clic abre la sesión.',
    agentIntegrations: 'Integraciones de agentes',
    agentInstalled: 'Se encontró {{path}}',
    agentNotInstalled: 'No está instalado en esta máquina',
    agentDetecting: 'Comprobando instalación…',
    enableAgent: 'Activar agente',
    agentDisabled: 'Apagado. Yira no lee sus archivos ni lo muestra en Actividad.',
    agentStatusRequirement: 'El estado en vivo requiere la versión {{version}} o posterior.',
    agentUsageOnly: 'Muestra el uso en Actividad. Todavía no se puede abrir como sesión.',
    legacyHooksFound: 'Yira ya no necesita los hooks que instaló antes.',
    legacyHooksRemove: 'Quitar',
    worktreesDirectory: 'Carpeta de worktrees',
    worktreesDirectoryDescription: 'Dónde se crean los worktrees nuevos de los agentes. Si no eliges ninguna, un workspace en una carpeta contenedora usa .worktrees dentro de ella, y uno que es un repositorio usa la carpeta de Yira. Los worktrees existentes se quedan donde están.',
    worktreesDirectoryDefault: 'Predeterminada: .worktrees en la carpeta contenedora, o worktrees en la carpeta de Yira',
    worktreesDirectoryChoose: 'Elegir carpeta',
    worktreesDirectoryReset: 'Usar predeterminada',
    modPanels: 'Paneles de mods de Claude Code',
    modPanelsDescription: 'Los mods que corren en una sesión de Claude Code abierta desde una terminal de Yira pueden mostrar paneles interactivos en la pestaña Mods del panel derecho.',
    modPanelsSteps: 'Copia el prompt y pégalo en Claude Code para crear un mod o adaptar uno existente. Explica cómo el mod se conecta con Yira, qué elementos puede dibujar e incluye el cliente para copiar en el mod.',
    copyModPanelPrompt: 'Copiar prompt',
    modPanelPromptCopied: 'Prompt copiado',
    showModPanelPrompt: 'Ver prompt',
    backToAbout: 'Volver a Acerca de',
    configure: 'Configurar',
    appThemeDescription: 'Se aplica a la interfaz y a las terminales que siguen el tema de la aplicación.',
    windowBackgroundEffect: 'Efecto de fondo de ventana',
    windowBackgroundNone: 'Ninguno',
    windowBackgroundMica: 'Mica',
    windowBackgroundAcrylic: 'Acrylic',
    windowBackgroundTranslucent: 'Translúcido',
    windowBackgroundRequiresRestart: 'Requiere reiniciar Yira.',
    windowBackgroundAppliedAfterRestart: 'Se aplicará al reiniciar Yira.',
    windowBackgroundBlurHelp: 'El desenfoque depende del escritorio: en GNOME usa la extensión Blur my Shell (Applications, clase Yira); en KDE, Hyprland y otros compositores, una regla de blur para la clase Yira.',
    requiresWindows11: 'Requiere Windows 11 o Linux',
    defaultAppearanceDescription: 'Solo se aplica al tema Default.',
    mode: 'Modo',
    themePreviewHint: 'Los cambios se aplican y guardan al instante.',
    followAppTheme: 'Default · Seguir aplicación',
    appearance: 'Apariencia',
    aboutAndUpdates: 'Acerca de y actualizaciones',
    supportAndReports: 'Soporte y reportes',
    supportDescription: 'Este repositorio público de GitHub recibe reportes de errores, preguntas y sugerencias.',
    publicReportsHint: 'Los reportes son públicos. Necesitas una cuenta de GitHub para enviar un reporte.',
    privacyPolicy: 'Política de privacidad',
    reportBug: 'Reportar un error',
    supportLinkError: 'No se pudo abrir el navegador. Copia el enlace del repositorio y ábrelo en tu navegador.',
    termsOfUse: 'Términos de uso / EULA',
    advanced: 'Avanzado',
    browser: 'Navegador',
    canvas: 'Lienzo',
    checkForUpdates: 'Buscar actualizaciones',
    checking: 'Buscando…',
    currentVersion: 'Versión actual',
    defaultStartPage: 'Página de inicio predeterminada',
    delayTimerNativeAttention: 'Demorar atención nativa de temporizadores',
    delayTimerNativeAttentionDescription: 'Espera 10 segundos antes de solicitar atención nativa para temporizadores completados.',
    density: 'Densidad',
    language: 'Idioma',
    languageDescription: 'Elige el idioma que se usa en Yira.',
    legalDocumentEnglish: 'Este documento está disponible en inglés y está incluido en esta versión de Yira para lectura sin conexión.',
    legalDocumentLinkError: 'No se pudo abrir este enlace en el navegador. Copia el enlace y ábrelo en tu navegador.',
    legalDocuments: 'Documentos legales',
    legalDocumentsDescription: 'Lee los documentos versionados incluidos en esta versión de Yira. No se requiere conexión a Internet.',
    english: 'English',
    spanish: 'Español',
    fonts: 'Fuentes',
    fontsSectionTitle: 'Tamaño y familia',
    searchFonts: 'Buscar fuentes',
    fontFamily: 'Familia de fuente',
    fontFamilyDescription: 'Elige fuentes instaladas en esta computadora.',
    interfaceFontFamily: 'Fuente de la interfaz',
    monoFontFamily: 'Fuente de terminal y código',
    bundledFont: '{{name}} (incluida)',
    useCustomFont: 'Usar “{{name}}”',
    noFontsFound: 'Ninguna fuente instalada coincide',
    gridAndSnapping: 'Cuadrícula y ajuste',
    gridSize: 'Tamaño de cuadrícula',
    gridVisible: 'Cuadrícula visible',
    homeUrl: 'URL de inicio',
    interfaceFontSize: 'Tamaño de fuente de la interfaz',
    keyboardShortcutCatalog: 'Atajos de teclado',
    pressShortcut: 'Pulsa un atajo…',
    resetAllShortcuts: 'Restablecer todos',
    resetToDefault: 'Restablecer valor predeterminado',
    latestFound: 'Última encontrada: v{{version}}',
    notificationsAndCreation: 'Notificaciones y creación',
    openRawCanvasJson: 'Abrir JSON sin procesar del lienzo',
    restartToInstall: 'Reiniciar para instalar',
    shortcuts: 'Atajos',
    shortcutsHelp: 'Haz clic en un atajo y pulsa una nueva combinación. Esc cancela. Los atajos que se muestran como texto plano no se pueden cambiar.',
    shortcutClosePanelsOrClearSelection: 'Cerrar paneles o limpiar selección',
    shortcutConfirmDialogAction: 'Confirmar acción del diálogo',
    shortcutCopySelection: 'Copiar selección',
    shortcutEditor: 'Editor',
    shortcutExplorer: 'Explorador',
    shortcutFocusLeftSplitPanel: 'Enfocar panel dividido izquierdo',
    shortcutFocusRightSplitPanel: 'Enfocar panel dividido derecho',
    shortcutNavigation: 'Navegación',
    shortcutFindInTerminal: 'Buscar en la terminal',
    shortcutMoveToTrash: 'Mover a la papelera',
    shortcutNextTab: 'Pestaña siguiente',
    shortcutNewAgentSession: 'Nueva sesión de agente',
    shortcutNewlineInPrompt: 'Salto de línea en el prompt',
    shortcutOpenHome: 'Abrir inicio',
    shortcutOpenLink: 'Abrir enlace',
    shortcutPaste: 'Pegar',
    shortcutPreviousTab: 'Pestaña anterior',
    shortcutRename: 'Renombrar',
    shortcutSaveFile: 'Guardar archivo',
    shortcutIssueConflict: 'Ya lo usa «{{name}}».',
    shortcutIssueInvalid: 'Usa una combinación con Ctrl, Cmd o Alt y una letra, número o tecla con nombre.',
    shortcutIssueReservedClipboard: 'Reservado para copiar y pegar.',
    shortcutIssueReservedEditing: 'Reservado para edición de texto y guardado.',
    shortcutIssueReservedSystem: 'Reservado por el sistema operativo.',
    shortcutWarningTerminal: 'Las terminales y los CLI de agentes usan esta tecla; dejará de llegarles.',
    shortcutContextual: 'Contextual',
    shortcutToggleFullscreen: 'Alternar pantalla completa',
    shortcutWindow: 'Ventana',
    snapEnabled: 'Ajuste activado',
    terminal: 'Terminal',
    agents: 'Agentes',
    terminalActivity: 'Actividad de terminal',
    terminalActivityDescription: 'Muestra u oculta los contadores de salida. La salida de terminal no solicita atención nativa.',
    timerNativeAttention: 'Atención nativa del temporizador',
    timerNativeAttentionDescription: 'Permite que este temporizador solicite atención nativa cuando termine.',
    themeAndActivity: 'Tema y actividad',
    tileContentFontSize: 'Tamaño de fuente del contenido del panel',
    tiles: 'Paneles',
    updateAvailable: 'Se encontró la actualización {{version}}. La descarga continuará en segundo plano.',
    updateChecking: 'Buscando una versión más reciente en GitHub Releases.',
    updateDiagnostics: 'Diagnósticos de actualizaciones',
    updateDiagnosticsDescription: 'Guarda eventos locales de actualización para investigar fallos de actualización.',
    updateDownloaded: 'La actualización {{version}} está lista. Reinicia Yira para instalarla.',
    updateDownloading: 'Descargando actualización.',
    updateDownloadingProgress: 'Descargando actualización ({{percent}}%).',
    updateStatusAvailable: 'DISPONIBLE',
    updateStatusChecking: 'BUSCANDO',
    updateStatusDownloaded: 'DESCARGADA',
    updateStatusDownloading: 'DESCARGANDO',
    updateStatusError: 'ERROR',
    updateStatusIdle: 'EN ESPERA',
    updateStatusUnsupported: 'NO COMPATIBLE',
    updateStatusUpToDate: 'ACTUALIZADO',
    updateUnsupported: 'Las actualizaciones automáticas solo están disponibles en versiones instaladas.',
    updateUpToDate: 'Ya tienes la última versión publicada.',
    updateUnable: 'No se pueden buscar actualizaciones en este momento.',
    updateWaiting: 'Busca actualizaciones manualmente o espera la comprobación en segundo plano.',
    versionAndReleases: 'Versión y lanzamientos',
    workspaceInternals: 'Aspectos internos del espacio de trabajo',
    theme: 'Tema',
    light: 'Claro',
    dark: 'Oscuro',
    system: 'Sistema',
  },
  dialogs: {
    closeDialog: 'Cerrar diálogo',
    confirmationRequired: 'Se requiere confirmación',
    inputRequired: 'Se requiere información',
    value: 'Valor',
    persistedStateWarning: 'Esta acción cambia el estado guardado del espacio de trabajo.',
  },
  workspace: {
    general: 'General',
    terminal: 'Terminal',
    scripts: 'Comandos',
    agents: 'Agentes',
    sourceControl: 'Source Control',
    repository: 'Repositorio',
    selectRepositories: 'Seleccionar repositorios',
    gitDiffEnabled: 'Contar cambios de Git',
    gitDiffEnabledHelp: 'Muestra las líneas agregadas y eliminadas de este workspace. Desactívalo en carpetas como el home, donde los repositorios encontrados no tienen que ver con este trabajo.',
    noRepositoriesConfigured: 'No hay repositorios configurados',
    configureSourceControl: 'Configurar Source Control',
    canvas: 'Lienzo',
    grid: 'Cuadrícula',
    workspace: 'Espacio de trabajo',
    workspaceName: 'Nombre del espacio de trabajo',
    workspaceSettings: 'Configuración del espacio de trabajo',
    workspaceType: 'Tipo de espacio de trabajo',
    rootFolder: 'Carpeta raíz',
    noFolderSelected: 'No se seleccionó ninguna carpeta',
    initialCommand: 'Comando inicial',
    optionalCommand: 'Comando opcional para nuevas terminales',
    customScriptsHelp: 'Agrega comandos del espacio de trabajo junto a los scripts de package.json.',
    noCustomScripts: 'Aún no hay comandos propios.',
    addCustomScript: 'Agregar comando',
    customScriptName: 'Nombre',
    customScriptNamePlaceholder: 'Iniciar servidor de desarrollo',
    customScriptCommand: 'Comando',
    customScriptCommandPlaceholder: 'npm run dev',
    removeCustomScript: 'Quitar comando',
    remoteTerminal: 'Terminal remota',
    saveWorkspace: 'Guardar espacio de trabajo',
    manageWorkspaces: 'Administrar espacios de trabajo',
    saveChanges: 'Guardar cambios',
    saving: 'Guardando…',
    untitledWorkspace: 'Espacio de trabajo sin título',
    noRootFolder: 'Sin carpeta raíz',
    selectFolder: 'Seleccionar',
    clearFolder: 'Limpiar',
    remoteTerminalRequirements: 'Requisitos de la terminal remota',
    remoteTerminalHelpTitle: 'Tailscale y SSH se mantienen fuera de Yira',
    remoteTerminalHelpMessage: 'Usa localhost con un servidor SSH local para la primera prueba. Para la notebook, instala e inicia sesión en Tailscale en ambas computadoras; la notebook Linux debe ejecutar un servidor SSH y aceptar este usuario. Yira solo inicia el cliente SSH local; las contraseñas, claves, verificación del host y permisos de Tailnet se mantienen fuera de Yira.',
    hostTailscaleOrLocal: 'Host (Tailscale o local)',
    linuxUser: 'Usuario de Linux',
    sshPort: 'Puerto SSH',
    wakeOnLan: 'Wake-on-LAN',
    wakeOnLanMacAddress: 'Dirección MAC',
    wakeOnLanBroadcastAddress: 'Dirección broadcast',
    wakeOnLanUdpPort: 'Puerto UDP',
    wakeOnLanInvalidMac: 'Escribe una dirección MAC válida.',
    wakeOnLanInvalidBroadcast: 'Escribe una dirección broadcast IPv4 válida.',
    terminalHistory: 'Historial de terminal del espacio de trabajo',
    agentProvider: 'Proveedor de agente',
    agentProviders: 'Proveedores de agentes',
    noAgentProvider: 'Sin proveedor de agente',
    agentProviderHelp: 'Elige un proveedor para este espacio de trabajo. Sus argumentos se conservan al cambiar de proveedor.',
    claude: 'Claude',
    codex: 'Codex',
    agentProviderArgs: 'Argumentos (uno por línea)',
    agentProviderArgsPlaceholder: '--model\nvalor',
    claudeUsageTitle: 'Datos de uso de Claude',
    claudeUsageDescription: 'Yira agrega una línea de estado administrada a la configuración de Claude Code (~/.claude/settings.json) para leer los límites de uso (5 horas y semanal), contexto, costo, líneas cambiadas y modelo que Claude Code proporciona. Los guarda localmente en ~/.claude/statusline/. Nada sale de esta máquina. Si ya tienes una línea de estado propia, seguirá visible porque Yira la ejecuta después de guardar los datos; al desactivar se restaura. Se aplica a las nuevas sesiones de Claude Code.',
    claudeUsageActive: 'Activo',
    claudeUsageInactive: 'No activo',
    claudeUsageChainable: 'Hay una línea de estado propia y se conservará.',
    claudeUsageOutdated: 'Necesita reparación',
    claudeUsageError: 'Error de configuración',
    claudeUsageLoading: 'Consultando la configuración de Claude Code…',
    claudeUsageActivate: 'Activar',
    claudeUsageRepair: 'Reparar',
    claudeUsageDeactivate: 'Desactivar',
    claudeUsageEnabledMessage: 'La captura de uso de Claude está activada.',
    claudeUsageDisabledMessage: 'La captura de uso de Claude está desactivada.',
    claudeUsageActionError: 'No se pudo actualizar la configuración de Claude Code.',
    closeRemoteTerminalHelp: 'Cerrar ayuda de terminal remota',
    gotIt: 'Entendido',
    editWorkspace: 'Editar espacio de trabajo',
    workspaceDraft: 'Borrador del espacio de trabajo',
    applyDraft: 'Aplicar borrador',
    saveChangesFailed: 'No se pudieron guardar los cambios del espacio de trabajo',
    willRemove: 'Se eliminará',
    new: 'Nuevo',
    confirmRemovalByName: 'Escribe {{name}}',
    removeFromYira: 'Quitar de Yira',
    undoRemoval: 'Deshacer eliminación',
    discardDraft: 'Descartar borrador',
    configure: 'Configurar espacio de trabajo',
    focus: 'Enfocar espacio de trabajo',
    deactivate: 'Desactivar espacio de trabajo',
    actions: 'Acciones del espacio de trabajo',
    deactivateConfirmTitle: '¿Desactivar {{name}}?',
    deactivateConfirmMessage: 'Se cerrarán todas las terminales de este espacio de trabajo, incluidas las sesiones de Claude o Codex en curso y cualquier proceso iniciado en ellas. Se perderá el trabajo no guardado en las terminales. El espacio de trabajo sigue en la lista y puedes abrirlo de nuevo.',
    deactivateConfirm: 'Desactivar',
    deactivateWarning: 'Se detendrán los procesos que corren en estas terminales.',
    gitDiffTooltip: 'Incluye los repositorios de la raíz, de las carpetas hijas directas y los seleccionados en la configuración. Diff neto de commits pendientes y cambios sin commit desde el ancestro común con la referencia remota conocida (+{{additions}} −{{deletions}}). Puede no representar el último push.',
    gitDiffUnavailable: 'El diff de Git no está disponible para este espacio de trabajo.',
  },
  workspacePanel: {
    explorer: 'Explorador',
    agents: 'Agentes',
    sourceControl: 'Source Control',
    mods: 'Mods',
    noModPanels: 'Todavía no hay paneles de mods. Los mods de Claude Code que corren en las terminales de este espacio de trabajo pueden publicar paneles aquí con el kit de mods de Yira.',
    terminalFallback: 'Terminal',
  },
  sourceControl: {
    noChanges: 'Sin cambios',
    noCommits: 'No hay commits',
    unknownDate: 'Fecha desconocida',
    noSubject: '(sin asunto)',
    commits: 'Commits',
    loadingHistory: 'Cargando historial…',
    loadHistoryError: 'No se pudo cargar el historial: {{error}}',
    outgoing_one: '{{count}} por subir',
    outgoing_other: '{{count}} por subir',
    latestRemote: 'Últimos en remoto',
    noRemoteComparison: 'No hay comparación remota',
    latestLocal: 'Últimos locales',
    fetchRefs: 'Obtener referencias',
    behind_one: '{{count}} detrás',
    behind_other: '{{count}} detrás',
    ahead_one: '{{count}} por delante',
    ahead_other: '{{count}} por delante',
    pullThenPush: 'Pull y luego Push',
    requiresUpstream: '{{action}} requiere una rama upstream',
    working: 'En curso…',
    loading: 'Cargando…',
    noBranch: 'Sin rama',
    loadingSourceControl: 'Cargando control de código fuente…',
    notGitRepository: 'Este espacio de trabajo no es un repositorio de Git.',
    retry: 'Reintentar',
    noUpstream: 'Sin upstream',
    stagedChanges: 'Cambios preparados',
    changes: 'Cambios',
    commitMessage: 'Mensaje del commit',
    commit: 'Crear commit',
    commitAndPush: 'Commit y push',
    retryOperation: 'Reintentar operación',
    openFile: 'Abrir archivo',
    openPath: 'Abrir {{path}}',
    noFiles: 'Sin archivos',
    stageFile: 'Preparar archivo',
    unstageFile: 'Quitar archivo de los preparados',
    stagePath: 'Preparar {{path}}',
    unstagePath: 'Quitar {{path}} de los preparados',
    stageFolder: 'Preparar cambios en {{path}}',
    unstageFolder: 'Quitar de los preparados los cambios en {{path}}',
    discardFile: 'Descartar cambios',
    discardPath: 'Descartar cambios en {{path}}',
    discardAll: 'Descartar todos los cambios',
    discardFileTitle: '¿Descartar cambios?',
    discardFileMessage: 'Se perderán los cambios en {{path}}.',
    discardDeleteFileMessage: 'Se eliminará el archivo sin seguimiento {{path}}.',
    discardAllTitle: '¿Descartar todos los cambios?',
    discardAllMessage: 'Se perderán los cambios sin preparar de {{count}} archivos.',
    discardAllWithUntrackedMessage: 'Se perderán los cambios sin preparar de {{count}} archivos y se eliminarán {{untracked}} archivos sin seguimiento.',
    discardAllUntrackedMessage: 'Se eliminarán {{count}} archivos sin seguimiento.',
    discardWarning: 'Esta acción no se puede deshacer.',
    discardConfirm: 'Descartar',
    loadStatusError: 'No se pudo cargar el estado del control de código fuente',
    loadHistoryErrorFallback: 'No se pudo cargar el historial de commits',
    onlyChanged: 'Solo con cambios',
    listView: 'Vista de lista',
    treeView: 'Vista de árbol',
    refreshAll: 'Actualizar todo',
    noChangedRepositories: 'No hay repositorios con cambios',
    repositories: 'repositorios',
    changed: 'con cambios',
    actionFetch: 'Obtener',
    actionSync: 'Sincronizar',
    repositoriesSummary: 'Repositorios ({{count}}) · {{changed}} con cambios',
    recentBranches: 'Recientes',
    localBranches: 'Locales',
    remoteBranches: 'Remotos',
    createBranch: "Crear branch '{{name}}'",
    createBranchFrom: 'Crear branch desde…',
    newBranchName: 'Nombre del nuevo branch',
    newBranchNameFrom: 'Nombre del nuevo branch desde {{branch}}',
    branchSearchPlaceholder: 'Buscar branches…',
    worktreeInUse: 'en uso en otro worktree',
    openInBrowser: 'Abrir en el navegador',
    publishBranch: 'Publicar branch',
    publishSetUpstream: 'push -u origin',
    agentsWorkingInRepository: 'Agentes trabajando en este repositorio',
    agentsInRepositoryMessage: 'Hay {{count}} agente(s) con terminal en este repositorio. Cambiar de branch cambia sus archivos.',
    changeAnyway: 'Cambiar igual',
    uncommittedChangesIn: 'Cambios sin commit en {{branch}}',
    changesSwitchQuestion: '¿Qué hago con los cambios al cambiar a {{branch}}?',
    carryChanges: 'Llevar cambios',
    stashAndSwitch: 'Stash y cambiar',
    savedChangesInBranch: 'Cambios guardados en este branch',
    savedChangesMessage: 'Hay cambios guardados (stash) al salir de {{branch}}. ¿Aplicarlos ahora?',
    applyChanges: 'Aplicar',
    abortOperation: 'Abortar',
    abortOperationTitle: '¿Abortar la operación?',
    abortOperationMessage: 'Se descartan los cambios de la operación en curso.',
    branchActions: 'Acciones de rama',
    continueAnyway: 'Continuar igual',
    continueDisabledReason: 'Resuelve los conflictos antes de continuar.',
    continueOperation: 'Continuar',
    filesWithConflicts: '{{count}} archivo(s) con conflictos',
    noConflictsContinue: 'No quedan conflictos. Puedes continuar.',
    mergeBadge: 'MERGE',
    mergeBranchInto: "Fusionar {{branch}} en {{current}}",
    mergeInProgress: 'Merge en curso',
    operationUncommittedMessage: 'Hay cambios sin commit. Git puede rechazar la operación si tocan los mismos archivos.',
    operationUncommittedTitle: 'Cambios sin commit',
    rebaseBadge: 'REBASE',
    rebaseCurrentOnto: "Rebase {{current}} sobre {{branch}}",
    rebaseInProgress: 'Rebase en curso',
    rebaseOperation: 'Rebase',
    rebasePublishedMessage: '{{current}} ya está en {{upstream}}. El rebase reescribe sus commits y el próximo push va a necesitar force.',
    rebasePublishedTitle: 'Rebase de un branch publicado',
  },
  tile: {
    terminal: 'Terminal',
    agent: 'Agente',
    note: 'Nota',
    browser: 'Navegador',
    timer: 'Temporizador',
    files: 'Archivos',
    board: 'Tablero',
    configure: 'Configurar panel',
    focus: 'Enfocar panel',
    close: 'Cerrar panel',
    detach: 'Separar panel',
    attach: 'Acoplar panel',
    newTerminal: 'Nueva terminal',
    newAgent: 'Nuevo agente',
    newNote: 'Nueva nota',
    newBrowser: 'Nuevo navegador',
    newTile: 'Nuevo tile',
    newTimer: 'Nuevo temporizador',
    newFiles: 'Nuevos archivos',
    tileSettings: 'Configuración del panel',
    untitled: 'Sin título',
    notifications: 'Notificaciones',
  },
  timer: {
    start: 'Iniciar',
    pause: 'Pausar',
    reset: 'Restablecer',
    minutes: 'Minutos',
    resume: 'Seguir',
    stop: 'Detener',
    done: 'Listo',
    addFive: '+5 min',
    addMinute: 'Sumar un minuto',
    subtractMinute: 'Restar un minuto',
    statusReady: 'TIMER',
    statusRunning: 'EN CURSO',
    statusPaused: 'EN PAUSA',
    statusDone: 'TERMINADO',
    durationMinutes: '{{count}} min',
    endsAt: 'Termina a las {{time}}',
    pausedRemaining: 'En pausa · quedan {{count}} min',
    finished: 'Sesión de {{count}} min terminada',
  },
  zen: {
    label: 'ZEN',
    toggle: 'Modo zen',
    toggleDescription: 'Los otros workspaces esperan al final',
    start: 'Iniciar zen',
    stop: 'Detener zen',
    exit: 'Salir del modo zen',
    waiting: '{{count}} en espera',
    summaryCompleted: 'SESIÓN ZEN TERMINADA',
    summaryStopped: 'SESIÓN ZEN DETENIDA',
    summaryEmpty: 'No pasó nada en otros workspaces.',
    whileAway: 'MIENTRAS ESTABAS EN ZEN',
    goTo: 'Ir',
    back: 'Volver al trabajo',
    ago: 'hace {{count}} min',
    justNow: 'recién',
    timer: 'Timer',
    openTimer: 'Timer zen',
    fullScreen: 'Volver a pantalla completa',
    fullScreenHint: 'Esc Esc sale de pantalla completa',
    goToWorkspace: 'Ir al workspace',
  },
  files: {
    actions: 'Acciones',
    clearFilter: 'Limpiar filtro',
    copiedRelativePath: 'Se copió {{path}}',
    copiedCurrentPath: 'Ruta actual copiada',
    copyCurrentPath: 'Copiar ruta actual',
    copyRelativePath: 'Copiar ruta relativa',
    directory: 'Directorio',
    emptyFolder: 'Carpeta vacía',
    file: 'Archivo',
    fileOperationFailed: 'La operación de archivo falló',
    filterFolder: 'Filtrar carpeta',
    folder: 'Carpeta',
    ignored: 'Ignorados',
    itemCount_one: '{{visible}}/{{total}} elemento',
    itemCount_other: '{{visible}}/{{total}} elementos',
    loadingFiles: 'Cargando archivos',
    name: 'Nombre',
    noMatches: 'Sin coincidencias',
    noWorkspaceFolder: 'Sin carpeta de espacio de trabajo',
    noWorkspaceFolderMessage: 'Define una carpeta raíz en la configuración del espacio de trabajo para explorar archivos aquí.',
    openFolder: 'Abrir carpeta',
    path: 'RUTA',
    revealInExplorer: 'Mostrar en el explorador',
    newFile: 'Nuevo archivo',
    newFolder: 'Nueva carpeta',
    showHidden: 'Mostrar archivos ocultos',
    hideHidden: 'Ocultar archivos ocultos',
    rename: 'Renombrar',
    copyPath: 'Copiar ruta',
    moveToTrash: 'Mover a la papelera',
    trashTitle: 'Mover a la papelera',
    trashMessage: '¿Mover "{{name}}" a la papelera?',
    trashConfirm: 'Mover a la papelera',
    entryName: 'Nombre del archivo o carpeta',
    nameExists: 'Ya existe un archivo o carpeta con ese nombre',
    nameMissing: 'El archivo o carpeta ya no existe',
    errorEmpty: 'Escribe un nombre',
    errorInvalidSegment: 'El nombre tiene un segmento vacío o inválido',
    errorInvalidCharacter: 'El nombre contiene caracteres no permitidos',
    errorReservedName: 'Ese nombre está reservado por el sistema',
    errorTrailingDotOrSpace: 'El nombre no puede terminar en punto ni en espacio',
    errorTooLong: 'El nombre es demasiado largo',
    errorAbsolutePath: 'El nombre no puede ser una ruta absoluta',
    retry: 'Reintentar',
    size: 'Tamaño',
    type: 'Tipo',
    editor: 'Editor',
    preview: 'Vista previa',
    markdownEdit: 'Editar Markdown',
    markdownSplit: 'Editar y previsualizar Markdown',
    markdownPreview: 'Ver Markdown renderizado',
    imageUnavailable: 'Imagen no disponible',
    saved: 'Guardado',
    diffSideBySide: 'Lado a lado',
    diffInline: 'En línea',
    openDiffFile: 'Abrir archivo',
    diffLoading: 'Cargando diff…',
    diffBinary: 'No se pueden mostrar archivos binarios como texto.',
    diffTooLarge: 'Este archivo es demasiado grande para mostrarlo.',
    diffNoChanges: 'No hay diferencias.',
    diffStaged: 'Preparado',
    diffWorkingTree: 'Árbol de trabajo',
    dirty: 'Cambios sin guardar',
    conflict: 'Conflicto',
    missing: 'Este archivo ya no existe.',
    unsupported: 'Este archivo no se puede editar como texto.',
    reload: 'Recargar',
    overwrite: 'Sobrescribir',
  },
  terminal: {
    shellProfiles: 'Perfiles de shell',
    command: 'Comando',
    optionalStartupCommand: 'Comando de inicio opcional',
    refreshTerminal: 'Actualizar terminal',
    restart: 'Reiniciar',
    sshConnectionClosed: 'Conexión SSH cerrada',
    reconnect: 'Reconectar',
    reconnecting: 'Reconectando…',
    wakeOnLanPreparing: 'Preparando computadora remota…',
    wakeOnLanPacketSent: 'Paquete enviado; esperando respuesta…',
    wakeOnLanHostOnline: 'Equipo responde; esperando SSH…',
    wakeOnLanSshReady: 'SSH listo; conectando…',
    wakeOnLanUnconfirmed: 'Sin respuesta; activación no confirmada',
    searchPlaceholder: 'Buscar',
    searchNoResults: 'Sin resultados',
    searchPrevious: 'Coincidencia anterior',
    searchNext: 'Coincidencia siguiente',
    searchCaseSensitive: 'Distinguir mayúsculas',
    searchWholeWord: 'Palabra completa',
    searchRegex: 'Expresión regular',
    searchClose: 'Cerrar búsqueda',
  },
  canvas: {
    clearSelection: 'Limpiar selección',
    showAll: 'Mostrar todo',
  },
  board: {
    addNote: 'Añadir nota',
    approve: 'Aprobar',
    backlog: 'Pendientes',
    boardView: 'Vista de tablero',
    close: 'Cerrar tablero',
    history: 'Historial',
    newTask: 'Nueva tarea',
    open: 'Abrir tablero',
    reject: 'Rechazar',
    searchHistory: 'Buscar en el historial',
    workspaceBoard: 'Tablero del espacio de trabajo',
  },
  update: {
    downloading: 'Yira está descargando la nueva versión en segundo plano.',
    restartToInstall: 'Reiniciar para instalar',
    restartToInstallMessage: 'Reinicia Yira para instalar la versión descargada.',
    dismissBanner: 'Descartar aviso de actualización',
  },
  shortcuts: {
    focus: 'Enfocar',
    canvas: 'Lienzo',
    grid: 'Cuadrícula',
    split: 'Dividir',
    toggleSidebar: 'Alternar barra lateral',
  },
  ui: {
    boardType: 'TIPO',
    boardContext: 'CONTEXTO',
    boardRelated: 'RELACIONADAS',
    addNote: 'Añadir nota',
    deleteBacklogTask: 'Eliminar tarea pendiente',
    copyMcpConfig: 'Copiar comando de configuración de MCP',
    newTask: 'Nueva tarea',
    searchHistory: 'Buscar en el historial',
    back: 'Atrás',
    forward: 'Adelante',
    reload: 'Recargar',
    openExternally: 'Abrir externamente',
    webSurface: 'Superficie web',
    createWorkspaceContent: 'Crea una terminal, una nota, un navegador, un temporizador o un tablero del espacio de trabajo.',
    moveTile: 'Mover panel',
    resizeSplit: 'Cambiar tamaño de la división',
    color: 'Color',
    loadingNote: 'Cargando nota...',
    noteUntitled: 'Sin título',
    noteEdited: 'Editado {{time}}',
    noteWordCount_one: '{{count}} palabra',
    noteWordCount_other: '{{count}} palabras',
    rawState: 'Estado sin procesar',
    applyJson: 'Aplicar JSON',
    noItemsOpen: 'No hay elementos abiertos',
    configureTile: 'Configurar panel',
    focusTile: 'Enfocar panel',
    closeTile: 'Cerrar panel',
    detachTile: 'Separar panel',
    attachTile: 'Acoplar panel',
    hours: 'Horas',
    seconds: 'Segundos',
    loadDuration: 'Cargar duración',
    startTimer: 'Iniciar temporizador',
    stopTimer: 'Detener temporizador',
    resetTimer: 'Restablecer temporizador',
    unableToLoadDirectory: 'No se pudo cargar la carpeta',
    searchWorkspaceFiles: 'Buscar archivos del espacio de trabajo',
    searchFiles: 'Buscar archivos',
    closeSearch: 'Cerrar búsqueda',
    typeToSearchFiles: 'Escribe para buscar archivos',
    searching: 'Buscando…',
    noFilesFound: 'No se encontraron archivos',
    emptyFolder: 'Carpeta vacía',
    shellProfiles: 'Perfiles de shell',
    noteType: 'Tipo de nota',
    updates: 'Actualizaciones',
    dismissUpdateBanner: 'Descartar aviso de actualización',
    noteSuffix: 'NOTA',
    closedTasks_one: '{{count}} tarea cerrada',
    closedTasks_other: '{{count}} tareas cerradas',
    taskCount_one: '{{count}} tarea',
    taskCount_other: '{{count}} tareas',
    taskFallback: 'Tarea',
    boardBacklog: 'Pendientes',
    boardReady: 'Listo',
    boardInProgress: 'En curso',
    boardReview: 'Revisión',
    boardDone: 'Completado',
    empty: '[ VACÍO ]',
    tileUnavailable: '[ PANEL NO DISPONIBLE ]',
    loadingTile: '[ CARGANDO PANEL ]',
    emptyGrid: '[ CUADRÍCULA VACÍA ]',
    newTerminal: 'Nueva terminal',
    newBrowser: 'Nuevo navegador',
    newTimer: 'Nuevo temporizador',
    newNote: 'Nueva nota',
    editAction: 'Editar',
    renameAction: 'Cambiar nombre',
    duplicateAction: 'Duplicar',
    refreshAction: 'Actualizar',
    muteActivity: 'Silenciar actividad',
    unmuteActivity: 'Reactivar actividad',
    muteNotifications: 'Silenciar notificaciones',
    unmuteNotifications: 'Reactivar notificaciones',
    lock: 'Bloquear',
    unlock: 'Desbloquear',
    openMarkdownTile: 'Abrir en un panel Markdown',
    openFileTile: 'Abrir en un panel de archivo',
    copyPath: 'Copiar ruta',
    openBrowserTile: 'Abrir en un panel del navegador',
    copyUrl: 'Copiar URL',
    copyText: 'Copiar',
    cut: 'Cortar',
    paste: 'Pegar',
    selectAll: 'Seleccionar todo',
    sendToPrompt: 'Enviar a nuevo prompt',
    gridFull: 'La cuadrícula está llena',
    gridFullMessage: 'Los espacios de trabajo en cuadrícula admiten hasta {{count}} paneles.',
    refreshTerminal: 'Actualizar terminal',
    refreshTerminalMessage: '¿Actualizar "{{label}}"? Esto reiniciará la terminal y detendrá los procesos que estén en esa sesión.',
    refreshBrowser: 'Actualizar panel del navegador',
    refreshBrowserMessage: '¿Actualizar "{{label}}"? Se volverá a cargar la página actual.',
    refreshNote: 'Actualizar panel de notas',
    refreshNoteMessage: '¿Actualizar "{{label}}"? Se volverá a cargar la nota guardada y podrían perderse los cambios recientes sin guardar.',
    refreshTile: 'Actualizar panel',
    refreshTileMessage: '¿Actualizar "{{label}}"? Se volverá a cargar el contenido guardado y podrían perderse los cambios recientes sin guardar.',
    captureTaskTitle: 'Escribe el título de la tarea.',
    captureWork: 'Describe el trabajo que hay que hacer.',
    title: 'Título',
    task: 'Tarea',
    deleteTask: 'Eliminar tarea',
    deleteTaskMessage: '¿Eliminar "{{title}}" de Pendientes?',
    rejectTask: 'Rechazar tarea',
    rejectTaskMessage: 'Explica por qué "{{title}}" vuelve a En curso.',
    requiredNote: 'Nota obligatoria',
    show: 'Mostrar',
    updateReady: 'La actualización {{version}} está lista',
    restartUpdateMessage: 'Reinicia Yira para instalar la versión descargada.',
    downloadingUpdate: 'Descargando la actualización {{version}}',
    updateFound: 'Se encontró la actualización {{version}}',
    noteEditMode: 'Editar',
    notePreviewMode: 'Vista previa',
    noteSplitMode: 'Dividir',
    tileTypeFile: 'Archivo',
    yiraTile: 'Panel de Yira',
    tileComingSoon: '{{tile}} estará disponible próximamente',
    saveTile: 'Guardar {{tile}}',
    keepRunning: 'Seguir ejecutando',
    keepCurrent: 'Conservar actual',
    keepEditing: 'Seguir editando',
    keepTask: 'Conservar tarea',
    remove: 'Quitar',
    updateProgress: '{{percent}}% completado en segundo plano.',
    downloadingUpdateUnknown: 'Descargando actualización',
    updateFoundUnknown: 'Se encontró una actualización',
    editTile: 'Editar {{tile}}',
    remoteSsh: 'SSH remoto',
    configureRemoteTerminalFirst: 'Primero configura la terminal remota en los ajustes del espacio de trabajo',
    opensshMissing: 'OpenSSH no está instalado en este equipo',
    createSshTerminal: 'Crear una terminal conectada por SSH',
    configureStatus: '[ CONFIGURAR ]',
    opensshMissingStatus: '[ FALTA OPENSSH ]',
    usage: 'uso',
    unavailable: 'no disponible',
    resetUnavailable: 'reinicio no disponible',
    usageResets: 'se restablece {{date}}',
    fiveHourShort: '5 h',
    weeklyShort: 'sem.',
    providerAgent: 'agente de {{provider}}',
    downloadingUpdateMessage: 'La actualización se está descargando en segundo plano.',
    lockedStatus: '[ BLOQUEADO ]',
    unlockedStatus: '[ DESBLOQUEADO ]',
    errorStatus: '[ ERROR ]',
    richStatus: '[ FORMATO ]',
    markdownStatus: '[ MARKDOWN ]',
    taskDetails: 'Detalles de la tarea',
    createTask: 'Crear tarea',
    thisTile: 'este panel',
    closeTileMessage: '¿Cerrar "{{label}}"? Se podría perder una sesión en curso o el estado de una superficie sin guardar.',
    keepOpen: 'Mantener abierto',
    ready: 'Disponible',
    missing: 'No disponible',
    richNote: 'Nota con formato',
    markdownNote: 'Nota Markdown',
    command: 'Comando',
    optionalStartupCommand: 'Comando de inicio opcional',
    toggleZoom: 'Alternar zoom al 100%',
    focusReading: 'Enfocar · lectura',
  },
}

export const resources: Record<SupportedLanguage, { translation: TranslationResources }> = {
  en: { translation: en },
  es: { translation: es },
}

export type TranslationKeyResources = typeof en
