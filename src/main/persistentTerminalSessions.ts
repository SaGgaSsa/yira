import type {
  TerminalDaemonAlert,
  TerminalDaemonAgentState,
  TerminalDaemonEvent,
  TerminalDaemonMethods,
  TerminalDaemonSnapshot,
  TerminalDaemonSpawn,
} from '@shared/terminalDaemonProtocol'
import {
  sameTerminalSessionIdentity,
  terminalSessionDataChannel,
  terminalSessionExitChannel,
  terminalSessionLookupKey,
  type TerminalSessionIdentity,
  type TerminalSessionTarget,
} from '@shared/terminalSessionIdentity'
import type { AgentSessionSurface, TerminalCreateResult } from '@shared/types'
import { agentSessionRegistry, type AgentSessionRegistry } from './agents/registry'
import { mainText } from './i18n'
import { AgentTerminalTitleTracker } from './agents/terminalTitle'
import { isAgentUserInput } from './agents/terminal'
import type { TerminalProcessRoot } from './terminalProcessActivity'

const DATA_BATCH_THRESHOLD_CHARS = 256 * 1024
const FLOW_CONTROL_HIGH_WATERMARK_CHARS = 2_000_000
const FLOW_CONTROL_LOW_WATERMARK_CHARS = 500_000

/** The small transport surface used by the integration and by its tests. */
export interface PersistentTerminalTransport {
  request<M extends keyof TerminalDaemonMethods>(
    method: M,
    params: TerminalDaemonMethods[M]['params'],
  ): Promise<TerminalDaemonMethods[M]['result']>
  onEvent(callback: (event: TerminalDaemonEvent) => void): () => void
  onDisconnect(callback: (error: Error) => void): () => void
  disconnect(): void
}

/** Renderer boundary. Node and the daemon token never cross this boundary. */
export interface PersistentTerminalSubscriber {
  isDestroyed(): boolean
  send(channel: string, payload: unknown): void
  once?(event: 'destroyed', listener: () => void): void
  removeListener?(event: 'destroyed', listener: () => void): void
}

export interface PersistentTerminalSessionsOptions {
  connect: () => Promise<PersistentTerminalTransport>
  registry?: AgentSessionRegistry
  onAgentAlert?: (identity: TerminalSessionIdentity, alert: TerminalDaemonAlert | null) => void
  onAgentState?: (
    identity: TerminalSessionIdentity,
    provider: TerminalDaemonAgentState['provider'],
    state: TerminalDaemonAgentState['state'],
  ) => void
  onAgentExit?: (identity: TerminalSessionIdentity) => void
  onAgentDestroyed?: (identity: TerminalSessionIdentity) => void
  /** Minimum time between agent title updates; tests shorten it. */
  agentTitleIntervalMs?: number
  onDisconnect?: (error: Error) => void
  /** Milliseconds to coalesce terminal data sends per renderer (0 disables batching). */
  dataBatchIntervalMs?: number
}

interface SessionRecord {
  identity: TerminalSessionIdentity
  snapshot?: TerminalDaemonSnapshot
  sequence: number
  alert?: TerminalDaemonAlert | null
  agentRegistered: boolean
  renderers: Set<PersistentTerminalSubscriber>
  rendererCleanup: Map<PersistentTerminalSubscriber, () => void>
  captures: Set<TerminalDaemonEvent[]>
  stateEvents: TerminalDaemonEvent[]
  exited: boolean
  exitNotified: boolean
  pendingData: Map<PersistentTerminalSubscriber, string>
  dataFlushTimers: Map<PersistentTerminalSubscriber, ReturnType<typeof setTimeout>>
  rendererUnackedChars: Map<PersistentTerminalSubscriber, number>
  flowControlPaused: boolean
}

interface EventCapture {
  events: TerminalDaemonEvent[]
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value)
}

function keyFor(value: TerminalSessionTarget): string {
  return terminalSessionLookupKey(value)
}

function identityKey(identity: TerminalSessionIdentity): string {
  return `${keyFor(identity)}\u0000${identity.generation}`
}

function cloneIdentity(identity: TerminalSessionIdentity): TerminalSessionIdentity {
  return { ...identity }
}

function cloneSnapshot(snapshot: TerminalDaemonSnapshot): TerminalDaemonSnapshot {
  return {
    ...snapshot,
    identity: cloneIdentity(snapshot.identity),
    ...(snapshot.agent ? { agent: { ...snapshot.agent } } : {}),
    ...(snapshot.alert ? { alert: { ...snapshot.alert } } : {}),
    ...(snapshot.exitEvent ? { exitEvent: { ...snapshot.exitEvent } } : {}),
  }
}

export function terminalResultFromSnapshot(snapshot: TerminalDaemonSnapshot): TerminalCreateResult {
  return {
    identity: cloneIdentity(snapshot.identity),
    cols: snapshot.cols,
    rows: snapshot.rows,
    buffer: snapshot.buffer,
    ...(snapshot.exitEvent ? { exitEvent: { ...snapshot.exitEvent } } : {}),
    ...(snapshot.agent ? { agentSessionId: snapshot.agent.sessionId } : {}),
  }
}

function alertState(alert: TerminalDaemonAlert): {
  provider: TerminalDaemonAlert['provider']
  event: TerminalDaemonAlert['event']
  tileId: string
  priority: 'normal' | 'intervention'
} {
  return {
    ...alert,
    priority: alert.event === 'completed' ? 'normal' : 'intervention',
  }
}

function eventIdentity(event: TerminalDaemonEvent): TerminalSessionIdentity {
  return event.identity
}

function isEventForIdentity(event: TerminalDaemonEvent, identity: TerminalSessionIdentity): boolean {
  return sameTerminalSessionIdentity(eventIdentity(event), identity)
}

/**
 * Owns the main-process side of durable terminal sessions.
 *
 * It keeps the daemon subscription alive independently of renderer views. A
 * renderer receives only an xterm snapshot and sequenced live events.
 */
export class PersistentTerminalSessions {
  private readonly connect: () => Promise<PersistentTerminalTransport>

  private readonly registry: AgentSessionRegistry

  private readonly dataBatchIntervalMs: number

  private supportsOutputPause = true

  private readonly onAgentAlert?: PersistentTerminalSessionsOptions['onAgentAlert']

  private readonly onAgentState?: PersistentTerminalSessionsOptions['onAgentState']

  private readonly onAgentExit?: PersistentTerminalSessionsOptions['onAgentExit']

  private readonly onAgentDestroyed?: PersistentTerminalSessionsOptions['onAgentDestroyed']

  private readonly onDisconnect?: PersistentTerminalSessionsOptions['onDisconnect']

  /** Reads agent titles from the output stream, so it also works with daemons from older releases. */
  private readonly agentTitles: AgentTerminalTitleTracker

  private readonly sessions = new Map<string, SessionRecord>()

  private readonly targetTails = new Map<string, Promise<void>>()

  private readonly targetOperations = new Map<string, Set<Promise<unknown>>>()

  private readonly rendererTails = new Map<string, Promise<void>>()

  private readonly creating = new Map<string, Promise<TerminalDaemonSnapshot>>()

  private readonly deletingWorkspaces = new Set<string>()

  private readonly workspaceDestructions = new Map<string, Promise<void>>()

  /** Last destroyed generation for each target. It rejects late snapshots. */
  private readonly destroyedGenerations = new Map<string, number>()

  private readonly destroyedWorkspaces = new Set<string>()

  private client: PersistentTerminalTransport | undefined

  private clientEventCleanup: (() => void) | undefined

  private clientDisconnectCleanup: (() => void) | undefined

  private connectPromise: Promise<PersistentTerminalTransport> | undefined

  private hydrationPromise: Promise<void> | undefined

  private shutdownPromise: Promise<void> | undefined

  private connectionFailure: Error | undefined

  private shuttingDown = false

  constructor(options: PersistentTerminalSessionsOptions) {
    this.connect = options.connect
    this.registry = options.registry ?? agentSessionRegistry
    this.onAgentAlert = options.onAgentAlert
    this.onAgentState = options.onAgentState
    this.onAgentExit = options.onAgentExit
    this.onAgentDestroyed = options.onAgentDestroyed
    this.onDisconnect = options.onDisconnect
    this.dataBatchIntervalMs = options.dataBatchIntervalMs ?? 16
    this.agentTitles = new AgentTerminalTitleTracker({
      publish: (workspaceId, tileId, title) => { this.registry.updateLiveTitle(workspaceId, tileId, title) },
      ...(options.agentTitleIntervalMs !== undefined ? { intervalMs: options.agentTitleIntervalMs } : {}),
    })
  }

  isAcceptingSessions(): boolean {
    return !this.shuttingDown
  }

  /** Sessions this process knows about whose PTY is still running. */
  runningSessionCount(): number {
    let count = 0
    for (const record of this.sessions.values()) {
      if (!record.exited) count += 1
    }
    return count
  }

  /** List running terminal roots with valid process ids. */
  listRunningTerminalProcesses(): TerminalProcessRoot[] {
    const roots: TerminalProcessRoot[] = []
    for (const record of this.sessions.values()) {
      const pid = record.snapshot?.pid
      if (record.exited || typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) continue
      roots.push({ workspaceId: record.identity.workspaceId, tileId: record.identity.tileId, pid })
    }
    return roots
  }

  /** Clear a transport-loss gate only when the caller explicitly recovered. */
  recoverConnection(): void {
    if (this.shuttingDown) return
    this.connectionFailure = undefined
  }

  restore(): Promise<void> {
    return this.hydrate()
  }

  /** Hydrate all daemon sessions, including sessions from unopened workspaces. */
  hydrate(): Promise<void> {
    if (this.hydrationPromise) return this.hydrationPromise
    const hydration = (async () => {
      const client = await this.ensureClient()
      const snapshots = await client.request('list', undefined)
      await Promise.allSettled(snapshots.map(async (listed) => {
        if (this.destroyedWorkspaces.has(listed.identity.workspaceId)) return
        const attached = await this.attach(listed.identity)
        if (!attached) return
      }))
    })()
    let tracked!: Promise<void>
    tracked = hydration.then(
      () => {
        if (this.hydrationPromise === tracked) this.hydrationPromise = undefined
      },
      (error) => {
        if (this.hydrationPromise === tracked) this.hydrationPromise = undefined
        throw error
      },
    )
    this.hydrationPromise = tracked
    return tracked
  }

  /**
   * Attach the main process to a target. The daemon is authoritative for the
   * generation and returns null when no durable session exists.
   */
  async attach(target: TerminalSessionTarget): Promise<TerminalDaemonSnapshot | null> {
    return this.runTarget(keyFor(target), async () => {
      const client = await this.ensureClient()
      const snapshot = await client.request('attach', target)
      if (!snapshot) return null
      if (this.destroyedWorkspaces.has(snapshot.identity.workspaceId)) return null
      if (!this.adoptSnapshot(snapshot)) return null
      return cloneSnapshot(snapshot)
    })
  }

  /** Move a running agent session between the Agents View and a canvas tile. */
  async setAgentSurface(target: TerminalSessionTarget, surface: AgentSessionSurface): Promise<void> {
    return this.runTarget(keyFor(target), async () => {
      const client = await this.ensureClient()
      const snapshot = await client.request('attach', target)
      if (!snapshot) throw new Error('Agent session is no longer running')
      const updated = await client.request('setAgentSurface', { identity: snapshot.identity, surface })
        .catch((error: unknown) => {
          // A daemon started by an older Yira keeps running across updates
          // while it owns sessions, and it predates this method.
          if (error instanceof Error && error.message === 'Unknown terminal daemon method') {
            throw new Error(mainText('outdatedTerminalService'))
          }
          throw error
        })
      const record = this.sessions.get(identityKey(snapshot.identity))
      if (record) record.snapshot = cloneSnapshot(updated)
      this.registry.updateSurface(snapshot.identity.workspaceId, snapshot.identity.tileId, surface)
    })
  }

  /**
   * Resolve an existing target before invoking the launch builder. The launch
   * builder therefore runs only for a genuinely new daemon session.
   */
  create(
    target: TerminalSessionTarget,
    build: () => Promise<TerminalDaemonSpawn> | TerminalDaemonSpawn,
  ): Promise<TerminalDaemonSnapshot> {
    const acceptedBeforeDeletion = !this.deletingWorkspaces.has(target.workspaceId)
    if (!acceptedBeforeDeletion || this.destroyedWorkspaces.has(target.workspaceId)) {
      return Promise.reject(new Error('Terminal workspace is being deleted'))
    }
    const key = keyFor(target)
    const current = this.creating.get(key)
    if (current) return current

    const creation = this.runTarget(key, async () => {
      const client = await this.ensureClient()
      const existing = await client.request('attach', target)
      if (existing) {
        if (this.adoptSnapshot(existing)) return cloneSnapshot(existing)
        const currentSnapshot = this.sessions.get(identityKey(existing.identity))?.snapshot
        if (currentSnapshot) return cloneSnapshot(currentSnapshot)
      }
      if (this.shuttingDown) throw new Error('Terminal sessions are shutting down')
      if ((this.deletingWorkspaces.has(target.workspaceId) && !acceptedBeforeDeletion)
        || this.destroyedWorkspaces.has(target.workspaceId)) {
        throw new Error('Terminal workspace is being deleted')
      }
      const spawn = await build()
      if (this.shuttingDown) throw new Error('Terminal sessions are shutting down')
      if (this.deletingWorkspaces.has(target.workspaceId) && !acceptedBeforeDeletion) {
        throw new Error('Terminal workspace is being deleted')
      }
      const created = await client.request('create', spawn)
      if (!this.adoptSnapshot(created, 'created')) {
        const currentSnapshot = this.sessions.get(identityKey(created.identity))?.snapshot
        if (!currentSnapshot) throw new Error('Terminal session identity is stale')
        return cloneSnapshot(currentSnapshot)
      }
      return cloneSnapshot(created)
    })
    this.creating.set(key, creation)
    void creation.then(() => undefined, () => undefined).then(() => {
      if (this.creating.get(key) === creation) this.creating.delete(key)
    })
    return creation
  }

  /**
   * Restart the agent of a target under the same tile. The registry keeps the session throughout, so no
   * view sees it disappear. The launch is built first: a failure there leaves the running agent alone.
   */
  replace(
    target: TerminalSessionTarget,
    build: () => Promise<TerminalDaemonSpawn> | TerminalDaemonSpawn,
  ): Promise<TerminalDaemonSnapshot> {
    const key = keyFor(target)
    return this.runTarget(key, async () => {
      const client = await this.ensureClient()
      const existing = await client.request('attach', target)
      if (!existing?.agent || existing.exitEvent) throw new Error('Agent session is no longer running')
      const spawn = await build()
      if (this.shuttingDown) throw new Error('Terminal sessions are shutting down')
      if (this.deletingWorkspaces.has(target.workspaceId) || this.destroyedWorkspaces.has(target.workspaceId)) {
        throw new Error('Terminal workspace is being deleted')
      }

      // Whatever the old PTY still reports must not reach the registry.
      this.markDestroyed(existing.identity)
      try {
        await client.request('destroyCurrent', target)
      } catch (error) {
        this.destroyedGenerations.delete(key)
        throw error
      }
      this.removeRecord(existing.identity, false)
      this.onAgentDestroyed?.(existing.identity)

      try {
        const created = await client.request('create', {
          ...spawn,
          // The start time orders the session lists, and this is the same session.
          ...(spawn.agent ? { agent: { ...spawn.agent, startedAt: existing.agent.startedAt } } : {}),
        })
        if (!this.adoptSnapshot(created, 'restarted')) throw new Error('Terminal session identity is stale')
        return cloneSnapshot(created)
      } catch (error) {
        this.registry.markExited(target.workspaceId, target.tileId)
        throw error
      }
    })
  }

  async snapshot(identity: TerminalSessionIdentity): Promise<TerminalDaemonSnapshot> {
    return this.runTarget(keyFor(identity), async () => {
      const client = await this.ensureClient()
      const snapshot = await client.request('snapshot', identity)
      if (!this.adoptSnapshot(snapshot)) throw new Error('Terminal session identity is stale')
      return cloneSnapshot(snapshot)
    })
  }

  /**
   * Serialize renderer attach/detach per identity. Events are captured before
   * rendererAttach and sent after its snapshot as live IPC events.
   */
  async rendererAttach(
    identity: TerminalSessionIdentity,
    sender: PersistentTerminalSubscriber,
  ): Promise<TerminalDaemonSnapshot> {
    return this.runRenderer(identity, async () => {
      const client = await this.ensureClient()
      const record = this.sessions.get(identityKey(identity))
      const capture: EventCapture = { events: [] }
      const activeRecord = record ?? this.ensureRecord(identity)
      activeRecord.captures.add(capture.events)
      let snapshot: TerminalDaemonSnapshot
      try {
        snapshot = await client.request('rendererAttach', identity)
      } finally {
        activeRecord.captures.delete(capture.events)
      }

      const adopted = this.adoptSnapshot(snapshot)
      const current = this.sessions.get(identityKey(snapshot.identity))
      if (!adopted || !current || !sameTerminalSessionIdentity(current.identity, identity)) {
        if (!current || current.renderers.size === 0) {
          try { await client.request('rendererDetach', identity) } catch { /* stale renderer cleanup */ }
        }
        throw new Error('Terminal session identity is stale')
      }
      if (!this.addRenderer(current, sender)) {
        if (current.renderers.size === 0) {
          try { await client.request('rendererDetach', identity) } catch { /* stale renderer cleanup */ }
        }
        throw new Error('Terminal renderer is destroyed')
      }

      // The snapshot's alert is the current semantic state. It is sent even
      // when it was emitted before the snapshot, so a newly mounted view gets
      // the state without relying on a previous event.
      this.sendAlert(sender, snapshot.identity, snapshot.alert ?? null)
      for (const event of capture.events) {
        if (event.sequence > snapshot.sequence && isEventForIdentity(event, snapshot.identity)) {
          if (event.event === 'data') this.queueRendererData(current, sender, event.data)
          else this.sendEvent(sender, event, current)
        }
      }
      return cloneSnapshot(snapshot)
    })
  }

  async rendererDetach(identity: TerminalSessionIdentity, sender: PersistentTerminalSubscriber): Promise<void> {
    await this.runRenderer(identity, async () => {
      const record = this.sessions.get(identityKey(identity))
      if (!record) return
      this.removeRenderer(record, sender)
      if (record.renderers.size > 0) return
      const client = this.client
      if (!client) return
      try {
        await client.request('rendererDetach', identity)
      } catch {
        // The daemon removes readiness when the transport disconnects. A
        // stale identity during renderer teardown is already detached.
      }
    })
  }

  async write(identity: TerminalSessionIdentity, data: string): Promise<void> {
    const client = await this.ensureClient()
    await client.request('write', { identity, data })
    if (isAgentUserInput(data)) {
      this.registry.recordActivity(identity.workspaceId, identity.tileId)
      this.broadcastAlert(identity, null)
    }
  }

  async resize(identity: TerminalSessionIdentity, cols: number, rows: number): Promise<void> {
    const client = await this.ensureClient()
    await client.request('resize', { identity, cols, rows })
  }

  async acknowledge(identity: TerminalSessionIdentity): Promise<void> {
    const client = await this.ensureClient()
    await client.request('acknowledge', identity)
    this.broadcastAlert(identity, null)
  }

  async destroy(identity: TerminalSessionIdentity): Promise<void> {
    this.recoverConnection()
    await this.runTarget(keyFor(identity), async () => {
      const client = await this.ensureClient()
      try {
        await client.request('destroy', identity)
      } catch (error) {
        if (!/stale|no longer active/i.test(errorMessage(error))) throw error
      }
      this.markDestroyed(identity)
      this.removeRecord(identity, true)
    })
  }

  /** Destroy the daemon's current generation, even when this process has no record. */
  async destroyCurrent(target: TerminalSessionTarget): Promise<void> {
    this.recoverConnection()
    await this.runTarget(keyFor(target), async () => {
      const client = await this.ensureClient()
      await client.request('destroyCurrent', target)
      const current = [...this.sessions.values()].find(record => keyFor(record.identity) === keyFor(target))
      if (current) {
        this.markDestroyed(current.identity)
        this.removeRecord(current.identity, true)
      }
    })
  }

  /** Block new creates for the workspace while the daemon removes all generations. */
  destroyWorkspace(workspaceId: string): Promise<void> {
    return this.removeWorkspaceSessions(workspaceId, true)
  }

  /** Close all workspace terminals while allowing the workspace to reopen. */
  closeWorkspace(workspaceId: string): Promise<void> {
    return this.removeWorkspaceSessions(workspaceId, false)
  }

  private removeWorkspaceSessions(workspaceId: string, permanent: boolean): Promise<void> {
    this.recoverConnection()
    const current = this.workspaceDestructions.get(workspaceId)
    if (current) return current
    this.deletingWorkspaces.add(workspaceId)
    const destruction = (async () => {
      await this.waitForWorkspaceOperations(workspaceId)
      const client = await this.ensureClient()
      await client.request('destroyWorkspace', { workspaceId })
      if (permanent) this.destroyedWorkspaces.add(workspaceId)
      for (const record of [...this.sessions.values()]) {
        if (record.identity.workspaceId === workspaceId) {
          this.markDestroyed(record.identity)
          this.removeRecord(record.identity, true)
        }
      }
    })()
    let tracked!: Promise<void>
    tracked = destruction.then(
      () => {
        this.deletingWorkspaces.delete(workspaceId)
        if (this.workspaceDestructions.get(workspaceId) === tracked) this.workspaceDestructions.delete(workspaceId)
      },
      (error) => {
        this.deletingWorkspaces.delete(workspaceId)
        if (this.workspaceDestructions.get(workspaceId) === tracked) this.workspaceDestructions.delete(workspaceId)
        throw error
      },
    )
    this.workspaceDestructions.set(workspaceId, tracked)
    return tracked
  }

  /** Disconnect only the main-process transport. Daemon PTYs remain alive. */
  async shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise
    this.shuttingDown = true
    this.shutdownPromise = (async () => {
      await Promise.allSettled([...this.creating.values()])
      const pendingConnect = this.connectPromise
      if (pendingConnect) await Promise.allSettled([pendingConnect])
      this.removeAllRenderers()
      this.agentTitles.dispose()
      const client = this.client
      this.client = undefined
      this.clientEventCleanup?.()
      this.clientEventCleanup = undefined
      this.clientDisconnectCleanup?.()
      this.clientDisconnectCleanup = undefined
      client?.disconnect()
    })()
    return this.shutdownPromise
  }

  private ensureRecord(identity: TerminalSessionIdentity): SessionRecord {
    const key = identityKey(identity)
    const existing = this.sessions.get(key)
    if (existing) return existing
    const record: SessionRecord = {
      identity: cloneIdentity(identity),
      sequence: 0,
      agentRegistered: false,
      renderers: new Set(),
      rendererCleanup: new Map(),
      captures: new Set(),
      stateEvents: [],
      exited: false,
      exitNotified: false,
      pendingData: new Map(),
      dataFlushTimers: new Map(),
      rendererUnackedChars: new Map(),
      flowControlPaused: false,
    }
    this.sessions.set(key, record)
    return record
  }

  /**
   * An agent found already running (after an app restart) has no record of
   * its turn, so it starts done unless it was launched with a first prompt.
   */
  private adoptSnapshot(
    snapshot: TerminalDaemonSnapshot,
    origin: 'created' | 'restarted' | 'existing' = 'existing',
  ): boolean {
    const key = identityKey(snapshot.identity)
    const targetKey = keyFor(snapshot.identity)
    if (this.destroyedWorkspaces.has(snapshot.identity.workspaceId)) return false
    const destroyedGeneration = this.destroyedGenerations.get(targetKey)
    if (destroyedGeneration !== undefined && snapshot.identity.generation <= destroyedGeneration) return false
    if (destroyedGeneration !== undefined && snapshot.identity.generation > destroyedGeneration) {
      this.destroyedGenerations.delete(targetKey)
    }
    const newerRecord = [...this.sessions.values()].find((candidate) => (
      keyFor(candidate.identity) === targetKey && candidate.identity.generation > snapshot.identity.generation
    ))
    if (newerRecord) return false
    for (const [existingKey, existing] of this.sessions) {
      if (existingKey !== key && keyFor(existing.identity) === targetKey) {
        this.removeAllRecordRenderers(existing)
        this.sessions.delete(existingKey)
      }
    }
    const record = this.ensureRecord(snapshot.identity)
    const previousAlert = record.alert
    const pendingStateEvents = record.stateEvents.filter((event) => event.sequence > snapshot.sequence)
    record.stateEvents = pendingStateEvents
    record.identity = cloneIdentity(snapshot.identity)
    record.snapshot = cloneSnapshot(snapshot)
    record.sequence = Math.max(record.sequence, snapshot.sequence)
    record.alert = previousAlert

    if (snapshot.agent && !record.agentRegistered) {
      this.registry.register({
        sessionId: snapshot.agent.sessionId,
        tileId: snapshot.identity.tileId,
        workspaceId: snapshot.identity.workspaceId,
        provider: snapshot.agent.provider,
        startedAt: snapshot.agent.startedAt,
        initialStatus: origin === 'created' && snapshot.agent.startsWithPrompt === true ? 'working' : 'done',
        ...(snapshot.agent.surface !== undefined ? { surface: snapshot.agent.surface } : {}),
        ...(snapshot.agent.title !== undefined ? { title: snapshot.agent.title } : {}),
        ...(snapshot.agent.cwd !== undefined ? { cwd: snapshot.agent.cwd } : {}),
        ...(snapshot.agent.worktreeRoot !== undefined ? { worktreeRoot: snapshot.agent.worktreeRoot } : {}),
        ...(snapshot.agent.worktreeBranch !== undefined ? { worktreeBranch: snapshot.agent.worktreeBranch } : {}),
        ...(snapshot.agent.worktrees !== undefined ? { worktrees: snapshot.agent.worktrees } : {}),
        ...(snapshot.agent.botId !== undefined ? { botId: snapshot.agent.botId } : {}),
        ...(snapshot.agent.environmentIds !== undefined ? { environmentIds: snapshot.agent.environmentIds } : {}),
        ...(origin === 'restarted' ? { restarted: true } : {}),
      })
      record.agentRegistered = true
      // The snapshot buffer ends with the terminal's current title.
      this.agentTitles.receive(snapshot.identity.workspaceId, snapshot.identity.tileId, snapshot.buffer)
    }
    if (snapshot.agentState) {
      this.applyAgentState(
        record,
        snapshot.agentState.provider,
        snapshot.agentState.state,
        snapshot.agentState.detail,
      )
    }
    if (snapshot.alert) {
      if (!sameAlert(previousAlert, snapshot.alert)) this.applyAlert(record, snapshot.alert)
    } else if (previousAlert) {
      this.applyAlert(record, null)
    }
    if (snapshot.exitEvent) {
      record.exited = true
      this.applyExit(record)
    }
    for (const event of pendingStateEvents) {
      if (!isEventForIdentity(event, snapshot.identity)) continue
      if (event.event === 'alert') this.applyAlert(record, event.alert)
      else if (event.event === 'agent-state') this.applyAgentState(record, event.provider, event.state, event.detail)
      else if (event.event === 'exit') {
        record.exited = true
        if (record.snapshot) record.snapshot = { ...record.snapshot, exitEvent: { ...event.exitEvent } }
        this.applyExit(record)
      }
    }
    // The alert may have reached the record before its agent was registered.
    this.syncUnseen(record)
    return true
  }

  private handleEvent(event: TerminalDaemonEvent): void {
    const identity = eventIdentity(event)
    if (this.destroyedWorkspaces.has(identity.workspaceId)) return
    const targetKey = keyFor(identity)
    const destroyedGeneration = this.destroyedGenerations.get(targetKey)
    if (destroyedGeneration !== undefined && identity.generation <= destroyedGeneration) return
    const newerRecord = [...this.sessions.values()].find((candidate) => (
      keyFor(candidate.identity) === targetKey && candidate.identity.generation > identity.generation
    ))
    if (newerRecord) return
    if (destroyedGeneration !== undefined && identity.generation > destroyedGeneration) {
      this.destroyedGenerations.delete(targetKey)
    }
    const record = this.ensureRecord(identity)
    if (event.sequence <= record.sequence) return
    record.sequence = event.sequence
    for (const capture of record.captures) capture.push(event)
    if (event.event === 'alert' || event.event === 'agent-state' || event.event === 'exit') {
      record.stateEvents.push(event)
      if (record.stateEvents.length > 256) record.stateEvents.splice(0, record.stateEvents.length - 256)
    }

    if (event.event === 'alert') {
      this.applyAlert(record, event.alert)
    } else if (event.event === 'agent-state') {
      this.applyAgentState(record, event.provider, event.state, event.detail)
    } else if (event.event === 'exit') {
      record.exited = true
      record.snapshot = record.snapshot
        ? { ...record.snapshot, sequence: event.sequence, exitEvent: { ...event.exitEvent } }
        : undefined
      this.applyExit(record)
    } else {
      if (record.snapshot) record.snapshot = { ...record.snapshot, sequence: event.sequence }
      if (record.agentRegistered) this.agentTitles.receive(identity.workspaceId, identity.tileId, event.data)
    }

    if (event.event !== 'agent-state') {
      for (const renderer of [...record.renderers]) {
        if (event.event === 'data') this.queueRendererData(record, renderer, event.data)
        else this.sendEvent(renderer, event, record)
      }
    }
  }

  private applyAgentState(
    record: SessionRecord,
    provider: TerminalDaemonAgentState['provider'],
    state: TerminalDaemonAgentState['state'],
    detail?: string,
  ): void {
    this.registry.applyAgentState(
      record.identity.workspaceId,
      record.identity.tileId,
      provider,
      state,
      detail,
    )
    this.onAgentState?.(record.identity, provider, state)
  }

  private applyAlert(record: SessionRecord, alert: TerminalDaemonAlert | null): void {
    const previous = record.alert
    if (sameAlertOrNull(previous, alert)) return
    record.alert = alert ? { ...alert } : null
    this.syncUnseen(record)
    this.onAgentAlert?.(record.identity, alert)
  }

  /** A session stays unseen while its alert exists; terminals without an agent are ignored. */
  private syncUnseen(record: SessionRecord): void {
    this.registry.updateUnseen(record.identity.workspaceId, record.identity.tileId, Boolean(record.alert))
  }

  private applyExit(record: SessionRecord): void {
    this.agentTitles.forget(record.identity.workspaceId, record.identity.tileId)
    if (record.agentRegistered || record.snapshot?.agent) {
      this.registry.markExited(record.identity.workspaceId, record.identity.tileId)
    }
    if (!record.exitNotified) {
      record.exitNotified = true
      this.onAgentExit?.(record.identity)
    }
  }

  private addRenderer(record: SessionRecord, sender: PersistentTerminalSubscriber): boolean {
    if (sender.isDestroyed()) return false
    if (record.renderers.has(sender)) return true
    record.renderers.add(sender)
    record.rendererUnackedChars.set(sender, record.rendererUnackedChars.get(sender) ?? 0)
    const onDestroyed = (): void => { void this.rendererDetach(record.identity, sender) }
    if (sender.once) {
      try {
        sender.once('destroyed', onDestroyed)
        record.rendererCleanup.set(sender, onDestroyed)
      } catch {
        record.renderers.delete(sender)
        record.rendererUnackedChars.delete(sender)
        return false
      }
    }
    return true
  }

  private removeRenderer(record: SessionRecord, sender: PersistentTerminalSubscriber): void {
    if (!record.renderers.delete(sender)) return
    this.cancelDataFlushTimer(record, sender)
    record.pendingData.delete(sender)
    const cleanup = record.rendererCleanup.get(sender)
    record.rendererCleanup.delete(sender)
    if (cleanup && sender.removeListener) {
      try { sender.removeListener('destroyed', cleanup) } catch { /* teardown is best effort */ }
    }
    record.rendererUnackedChars.delete(sender)
    this.evaluateFlowControl(record)
  }

  private removeAllRecordRenderers(record: SessionRecord): void {
    for (const sender of [...record.renderers]) this.removeRenderer(record, sender)
    record.captures.clear()
  }

  private removeAllRenderers(): void {
    for (const record of this.sessions.values()) this.removeAllRecordRenderers(record)
  }

  private removeRecord(identity: TerminalSessionIdentity, destroyed: boolean): void {
    const key = identityKey(identity)
    const record = this.sessions.get(key)
    if (!record) return
    this.removeAllRecordRenderers(record)
    this.sessions.delete(key)
    this.agentTitles.forget(identity.workspaceId, identity.tileId)
    if (destroyed && (record.agentRegistered || record.snapshot?.agent)) {
      this.registry.remove(identity.workspaceId, identity.tileId)
      this.onAgentDestroyed?.(identity)
    }
  }

  private markDestroyed(identity: TerminalSessionIdentity): void {
    const target = keyFor(identity)
    const current = this.destroyedGenerations.get(target) ?? 0
    this.destroyedGenerations.set(target, Math.max(current, identity.generation))
  }

  private sendEvent(sender: PersistentTerminalSubscriber, event: TerminalDaemonEvent, record?: SessionRecord): void {
    try {
      if (sender.isDestroyed()) return
      if (event.event === 'data') {
        sender.send(terminalSessionDataChannel(event.identity), event.data)
      } else if (event.event === 'exit') {
        if (record) this.flushRendererData(record, sender)
        sender.send(terminalSessionExitChannel(event.identity), event.exitEvent)
      } else if (event.event === 'alert') {
        this.sendAlert(sender, event.identity, event.alert)
      }
    } catch {
      // Renderer teardown is handled by its destroyed event.
    }
  }

  private queueRendererData(record: SessionRecord, sender: PersistentTerminalSubscriber, data: string): void {
    if (!data || sender.isDestroyed()) return
    const combined = (record.pendingData.get(sender) ?? '') + data
    if (this.dataBatchIntervalMs <= 0 || combined.length >= DATA_BATCH_THRESHOLD_CHARS) {
      record.pendingData.delete(sender)
      this.cancelDataFlushTimer(record, sender)
      this.sendBatchedData(record, sender, combined)
      return
    }
    record.pendingData.set(sender, combined)
    if (record.dataFlushTimers.has(sender)) return
    const timer = setTimeout(() => {
      this.flushRendererData(record, sender)
    }, this.dataBatchIntervalMs)
    record.dataFlushTimers.set(sender, timer)
  }

  private flushRendererData(record: SessionRecord, sender: PersistentTerminalSubscriber): void {
    const pending = record.pendingData.get(sender)
    record.pendingData.delete(sender)
    this.cancelDataFlushTimer(record, sender)
    if (pending) this.sendBatchedData(record, sender, pending)
  }

  private sendBatchedData(record: SessionRecord, sender: PersistentTerminalSubscriber, data: string): void {
    if (!data || sender.isDestroyed()) return
    try {
      sender.send(terminalSessionDataChannel(record.identity), data)
      const previous = record.rendererUnackedChars.get(sender) ?? 0
      record.rendererUnackedChars.set(sender, previous + data.length)
      this.evaluateFlowControl(record)
    } catch {
      // Renderer teardown is handled by its destroyed event.
    }
  }

  private cancelDataFlushTimer(record: SessionRecord, sender: PersistentTerminalSubscriber): void {
    const timer = record.dataFlushTimers.get(sender)
    if (!timer) return
    clearTimeout(timer)
    record.dataFlushTimers.delete(sender)
  }

  private evaluateFlowControl(record: SessionRecord): void {
    if (this.shuttingDown) return
    const client = this.client
    if (!client || !this.supportsOutputPause) return
    const counts = [...record.rendererUnackedChars.values()]
    const shouldPause = counts.some(value => value > FLOW_CONTROL_HIGH_WATERMARK_CHARS)
    const canResume = record.rendererUnackedChars.size === 0
      || counts.every(value => value <= FLOW_CONTROL_LOW_WATERMARK_CHARS)
    if (shouldPause && !record.flowControlPaused) {
      record.flowControlPaused = true
      void client.request('setOutputPaused', { identity: cloneIdentity(record.identity), paused: true })
        .catch(() => { this.supportsOutputPause = false })
    } else if (record.flowControlPaused && canResume) {
      record.flowControlPaused = false
      void client.request('setOutputPaused', { identity: cloneIdentity(record.identity), paused: false })
        .catch(() => { this.supportsOutputPause = false })
    }
  }

  acknowledgeData(identity: TerminalSessionIdentity, sender: PersistentTerminalSubscriber, charCount: number): void {
    const record = this.sessions.get(identityKey(identity))
    if (!record) return
    if (!record.rendererUnackedChars.has(sender)) return
    const current = record.rendererUnackedChars.get(sender) ?? 0
    record.rendererUnackedChars.set(sender, Math.max(0, current - charCount))
    this.evaluateFlowControl(record)
  }

  private sendAlert(
    sender: PersistentTerminalSubscriber,
    identity: TerminalSessionIdentity,
    alert: TerminalDaemonAlert | null,
  ): void {
    try {
      if (sender.isDestroyed()) return
      const record = this.sessions.get(identityKey(identity))
      if (record) this.flushRendererData(record, sender)
      sender.send(`terminal:agentAlert:${identity.tileId}`, alert ? alertState(alert) : null)
    } catch {
      // Renderer teardown is handled by its destroyed event.
    }
  }

  private broadcastAlert(identity: TerminalSessionIdentity, alert: TerminalDaemonAlert | null): void {
    const record = this.sessions.get(identityKey(identity))
    if (!record) return
    record.alert = alert
    this.syncUnseen(record)
    for (const renderer of [...record.renderers]) this.sendAlert(renderer, identity, alert)
  }

  private async runRenderer<T>(identity: TerminalSessionIdentity, action: () => Promise<T>): Promise<T> {
    const key = identityKey(identity)
    const previous = this.rendererTails.get(key) ?? Promise.resolve()
    const run = previous.catch(() => undefined).then(action)
    const tail = run.then(() => undefined, () => undefined)
    this.rendererTails.set(key, tail)
    void tail.then(() => {
      if (this.rendererTails.get(key) === tail) this.rendererTails.delete(key)
    })
    return run
  }

  private runTarget<T>(key: string, action: () => Promise<T>): Promise<T> {
    const previous = this.targetTails.get(key) ?? Promise.resolve()
    const run = previous.catch(() => undefined).then(action)
    const tail = run.then(() => undefined, () => undefined)
    this.targetTails.set(key, tail)
    const operations = this.targetOperations.get(key) ?? new Set<Promise<unknown>>()
    operations.add(run)
    this.targetOperations.set(key, operations)
    const cleanup = (): void => {
      operations.delete(run)
      if (operations.size === 0) this.targetOperations.delete(key)
      if (this.targetTails.get(key) === tail) this.targetTails.delete(key)
    }
    void run.then(cleanup, cleanup)
    return run
  }

  private async waitForWorkspaceOperations(workspaceId: string): Promise<void> {
    for (;;) {
      const pending: Promise<unknown>[] = []
      for (const [key, operations] of this.targetOperations) {
        let targetWorkspaceId: unknown
        try { targetWorkspaceId = JSON.parse(key)[0] } catch { targetWorkspaceId = undefined }
        if (targetWorkspaceId === workspaceId) pending.push(...operations)
      }
      if (pending.length === 0) return
      await Promise.allSettled(pending)
    }
  }

  private async ensureClient(): Promise<PersistentTerminalTransport> {
    if (this.client) return this.client
    if (this.shuttingDown) throw new Error('Terminal sessions are shutting down')
    if (this.connectionFailure) throw this.connectionFailure
    if (this.connectPromise) return this.connectPromise
    const pending = this.connect().then((client) => {
      if (this.shuttingDown) {
        client.disconnect()
        throw new Error('Terminal sessions are shutting down')
      }
      this.installClient(client)
      return client
    })
    this.connectPromise = pending
    void pending.then(() => undefined, () => undefined).then(() => {
      if (this.connectPromise === pending) this.connectPromise = undefined
    })
    return pending
  }

  private installClient(client: PersistentTerminalTransport): void {
    this.client = client
    // A new daemon connection starts with no pause requests from this process.
    this.supportsOutputPause = true
    for (const record of this.sessions.values()) record.flowControlPaused = false
    this.clientEventCleanup = client.onEvent((event) => this.handleEvent(event))
    this.clientDisconnectCleanup = client.onDisconnect((error) => {
      if (this.client !== client) return
      this.client = undefined
      this.clientEventCleanup?.()
      this.clientEventCleanup = undefined
      const disconnectCleanup = this.clientDisconnectCleanup
      this.clientDisconnectCleanup = undefined
      disconnectCleanup?.()
      this.hydrationPromise = undefined
      this.removeAllRenderers()
      if (!this.shuttingDown) this.connectionFailure = error
      this.onDisconnect?.(error)
    })
  }
}

function sameAlert(first: TerminalDaemonAlert | null | undefined, second: TerminalDaemonAlert): boolean {
  return !!first && first.provider === second.provider && first.event === second.event &&
    first.tileId === second.tileId && first.detail === second.detail
}
function sameAlertOrNull(
  first: TerminalDaemonAlert | null | undefined,
  second: TerminalDaemonAlert | null,
): boolean {
  if (!first || !second) return !first && !second
  return sameAlert(first, second)
}
