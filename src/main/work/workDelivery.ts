import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'
import type { AgentActiveSessionSnapshot, AgentSessionStatus } from '@shared/types'
import type { WorkMessage } from '@shared/work'

import type { AgentSessionRegistry } from '../agents/registry'
import type { TerminalDraftClearReason, TerminalDraftTracker } from './terminalDrafts'
import { WorkError, type WorkStore } from './workStoreContract'

export interface WorkDeliveryDependencies {
  store: Pick<WorkStore, 'pendingMessages' | 'markMessageDelivered' | 'subscribe'>
  registry: Pick<AgentSessionRegistry, 'get' | 'subscribe'>
  drafts: Pick<TerminalDraftTracker, 'hasDraft' | 'onChange' | 'clear'>
  /** Writes to the terminal without counting as user input. */
  write: (target: TerminalSessionTarget, data: string) => Promise<void>
  now?: () => number
  setTimer?: (callback: () => void, milliseconds: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/** How long a session must stay done before Yira types into it. */
const SETTLE_MS = 1_500
/** The agent needs a moment to take the paste before Enter sends it. */
const SUBMIT_DELAY_MS = 300
const PASTE_START = '\u001b[200~'
const PASTE_END = '\u001b[201~'

interface TrackedSession {
  sessionId: string
  status: AgentSessionStatus
  since: number
}

function sessionKey(target: TerminalSessionTarget): string {
  return JSON.stringify([target.workspaceId, target.tileId])
}

/** Keeps line breaks and tabs; any other control character could act as a key press. */
export function sanitizeWorkMessageText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
}

/**
 * Types the messages Yira owes into their sessions, one at a time and only while the agent
 * waits for the user with an empty prompt. It never writes during a turn or a question of
 * the agent, where the Enter could answer a permission dialog.
 */
export class WorkDelivery {
  private readonly store: WorkDeliveryDependencies['store']

  private readonly registry: WorkDeliveryDependencies['registry']

  private readonly drafts: WorkDeliveryDependencies['drafts']

  private readonly write: WorkDeliveryDependencies['write']

  private readonly now: () => number

  private readonly setTimer: (callback: () => void, milliseconds: number) => unknown

  private readonly clearTimer: (handle: unknown) => void

  private readonly tracked = new Map<string, TrackedSession>()

  private readonly delivering = new Set<string>()

  /** Sessions that must work and finish again before they get the next message. */
  private readonly awaitingTurn = new Map<string, { sawWorking: boolean }>()

  /** Message id pasted into each session and not submitted; it is never pasted twice. */
  private readonly pasted = new Map<string, string>()

  private readonly sleeps = new Map<() => void, unknown>()

  private unsubscribers: Array<() => void> = []

  private timer: unknown

  private started = false

  constructor(dependencies: WorkDeliveryDependencies) {
    this.store = dependencies.store
    this.registry = dependencies.registry
    this.drafts = dependencies.drafts
    this.write = dependencies.write
    this.now = dependencies.now ?? (() => Date.now())
    this.setTimer = dependencies.setTimer ?? ((callback, milliseconds) => setTimeout(callback, milliseconds))
    this.clearTimer = dependencies.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.unsubscribers = [
      this.registry.subscribe((snapshot) => this.onSessions(snapshot)),
      this.store.subscribe(() => this.evaluate()),
      this.drafts.onChange((target, reason) => this.onDraftCleared(target, reason)),
    ]
    this.evaluate()
  }

  stop(): void {
    this.started = false
    for (const unsubscribe of this.unsubscribers) unsubscribe()
    this.unsubscribers = []
    this.cancelTimer()
    for (const [resolve, handle] of this.sleeps) {
      this.clearTimer(handle)
      resolve()
    }
    this.sleeps.clear()
    this.tracked.clear()
    this.awaitingTurn.clear()
    this.pasted.clear()
  }

  /** Sends a message now even over a draft, which goes along with it. The agent must be done. */
  async forceDeliver(messageId: string): Promise<void> {
    if (!this.started) throw new WorkError('Message delivery is not running')
    const message = this.store.pendingMessages().find((candidate) => candidate.id === messageId)
    if (!message) throw new WorkError('This message is no longer pending')
    if (this.delivering.has(sessionKey(message))) {
      throw new WorkError('A message is already being sent to this session')
    }
    if (this.registry.get(message.workspaceId, message.tileId)?.status !== 'done') {
      throw new WorkError('The agent is not waiting for input')
    }
    if (!await this.deliver(message, true)) throw new WorkError('The agent stopped waiting for input')
  }

  private onSessions(snapshot: AgentActiveSessionSnapshot): void {
    const alive = new Set<string>()
    for (const session of snapshot.sessions) {
      if (session.status === 'exited') continue
      const key = sessionKey(session)
      alive.add(key)
      const previous = this.tracked.get(key)
      if (!previous || previous.sessionId !== session.sessionId) {
        if (previous) this.forget(key)
        this.tracked.set(key, { sessionId: session.sessionId, status: session.status, since: this.now() })
      } else if (previous.status !== session.status) {
        previous.status = session.status
        previous.since = this.now()
      }
      const turn = this.awaitingTurn.get(key)
      if (turn && session.status === 'working') turn.sawWorking = true
      else if (turn?.sawWorking && session.status === 'done') this.awaitingTurn.delete(key)
    }
    for (const key of [...this.tracked.keys()]) {
      if (!alive.has(key)) this.forget(key)
    }
    this.evaluate()
  }

  private forget(key: string): void {
    this.tracked.delete(key)
    this.awaitingTurn.delete(key)
    this.pasted.delete(key)
  }

  private onDraftCleared(target: TerminalSessionTarget, reason: TerminalDraftClearReason): void {
    const key = sessionKey(target)
    const session = this.tracked.get(key)
    if (!session) return
    const messageId = this.pasted.get(key)
    // In a dialog of the agent, Enter and Ctrl+C do not touch the prompt.
    if (messageId !== undefined && (session.status === 'done' || session.status === 'working')) {
      this.pasted.delete(key)
      if (reason === 'submitted') {
        // The user sent the pasted text, so it reached the agent.
        this.awaitingTurn.set(key, { sawWorking: session.status === 'working' })
        this.markDelivered(messageId)
      }
    }
    // Wait again: the agent has not reported yet what the user's key did.
    session.since = this.now()
    this.evaluate()
  }

  private markDelivered(messageId: string): void {
    try {
      this.store.markMessageDelivered(messageId)
    } catch (error) {
      console.warn('[work] could not mark a message as delivered', error)
    }
  }

  private cancelTimer(): void {
    if (this.timer === undefined) return
    this.clearTimer(this.timer)
    this.timer = undefined
  }

  private evaluate(): void {
    if (!this.started) return
    this.cancelTimer()
    let messages: WorkMessage[]
    try {
      messages = this.store.pendingMessages()
    } catch (error) {
      console.warn('[work] could not read the pending messages', error)
      return
    }

    const seen = new Set<string>()
    let nextCheck: number | undefined
    for (const message of messages) {
      const key = sessionKey(message)
      if (seen.has(key)) continue
      seen.add(key)
      if (this.delivering.has(key) || this.awaitingTurn.has(key)) continue
      const session = this.tracked.get(key)
      if (session?.status !== 'done' || this.drafts.hasDraft(message)) continue
      const wait = session.since + SETTLE_MS - this.now()
      if (wait > 0) {
        nextCheck = Math.min(wait, nextCheck ?? wait)
        continue
      }
      void this.deliver(message, false).catch((error) => {
        console.warn('[work] could not send a message to its session', error)
      })
    }

    if (nextCheck === undefined) return
    this.timer = this.setTimer(() => {
      this.timer = undefined
      this.evaluate()
    }, nextCheck)
  }

  private sleep(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        this.sleeps.delete(done)
        resolve()
      }
      this.sleeps.set(done, this.setTimer(done, milliseconds))
    })
  }

  /** False when the session stopped accepting input after the paste; the message stays pending. */
  private async deliver(message: WorkMessage, force: boolean): Promise<boolean> {
    const key = sessionKey(message)
    const target = { workspaceId: message.workspaceId, tileId: message.tileId }
    let sent = false
    this.delivering.add(key)
    try {
      sent = await this.typeMessage(key, target, message, force)
    } finally {
      this.delivering.delete(key)
    }
    // A failed write skips this: it is retried on the next change, not in a loop.
    this.evaluate()
    return sent
  }

  private async typeMessage(
    key: string,
    target: TerminalSessionTarget,
    message: WorkMessage,
    force: boolean,
  ): Promise<boolean> {
    if (this.pasted.get(key) !== message.id) {
      await this.write(target, `${PASTE_START}${sanitizeWorkMessageText(message.text)}${PASTE_END}`)
      this.pasted.set(key, message.id)
      await this.sleep(SUBMIT_DELAY_MS)
      // The user may have sent or discarded the pasted text meanwhile.
      if (!this.started || this.pasted.get(key) !== message.id) return false
      const status = this.registry.get(target.workspaceId, target.tileId)?.status
      if (status !== 'done' && status !== 'working') return false
      if (!force && this.drafts.hasDraft(target)) return false
    }

    const working = this.registry.get(target.workspaceId, target.tileId)?.status === 'working'
    this.awaitingTurn.set(key, { sawWorking: working })
    try {
      await this.write(target, '\r')
    } catch (error) {
      this.awaitingTurn.delete(key)
      throw error
    }
    this.pasted.delete(key)
    // A forced send takes the draft with it.
    if (force) this.drafts.clear(target)
    this.markDelivered(message.id)
    return true
  }
}
