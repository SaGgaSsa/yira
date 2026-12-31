import type { TerminalSessionTarget } from '@shared/terminalSessionIdentity'

import { isAgentUserInput } from '../agents/terminal'

/** `submitted` with Enter, `discarded` with Ctrl+C, `ended` with the session. */
export type TerminalDraftClearReason = 'submitted' | 'discarded' | 'ended'

export type TerminalDraftListener = (target: TerminalSessionTarget, reason: TerminalDraftClearReason) => void

const BRACKETED_PASTE = /\u001b\[200~[\s\S]*?(?:\u001b\[201~|$)/g
const X10_MOUSE_REPORT = /^\u001b\[M[\s\S]{3}$/
const ESCAPE_SEQUENCE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|O[ -~]|[\s\S])/g
// Tab and line feed add content; backspace and the other controls do not.
const TEXT_CHARACTER = /[^\u0000-\u0008\u000b-\u001f\u007f]/
// Ctrl+V and Alt+V make the agent attach the clipboard image to its prompt.
const ATTACH_KEYS = new Set(['\u0016', '\u001bv'])

function draftKey(target: TerminalSessionTarget): string {
  return JSON.stringify([target.workspaceId, target.tileId])
}

/**
 * Guesses from the keys alone whether a terminal holds text the user has not sent.
 * It errs towards a draft: writing over one would send it along with Yira's message.
 */
export class TerminalDraftTracker {
  private readonly drafts = new Set<string>()

  /** Sessions whose last typed text ends in `\`, where Enter adds a line instead of sending. */
  private readonly continuations = new Set<string>()

  private readonly listeners = new Set<TerminalDraftListener>()

  noteInput(target: TerminalSessionTarget, data: string): void {
    if (!isAgentUserInput(data) || X10_MOUSE_REPORT.test(data)) return
    // One Escape does not empty the prompt in every agent, so it keeps the draft.
    if (data === '\u0003') return this.reset(target, 'discarded')

    const key = draftKey(target)
    // Line breaks inside a paste are text, so the paste counts as one typed character.
    const typed = data.replace(BRACKETED_PASTE, 'x')
    // Alt+Enter and a trailing backslash add a line to the prompt.
    const addsLine = typed.endsWith('\u001b\r') || typed.endsWith('\\\r')
      || (typed === '\r' && this.continuations.has(key))
    if (typed.endsWith('\r') && !addsLine) return this.reset(target, 'submitted')

    if (!ATTACH_KEYS.has(data) && !TEXT_CHARACTER.test(typed.replace(ESCAPE_SEQUENCE, ''))) return
    this.drafts.add(key)
    if (typed.endsWith('\\')) this.continuations.add(key)
    else this.continuations.delete(key)
  }

  hasDraft(target: TerminalSessionTarget): boolean {
    return this.drafts.has(draftKey(target))
  }

  /** The session ended. */
  clear(target: TerminalSessionTarget): void {
    this.reset(target, 'ended')
  }

  onChange(listener: TerminalDraftListener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Listeners also hear a submit without a draft, since Enter may send text the tracker never saw. */
  private reset(target: TerminalSessionTarget, reason: TerminalDraftClearReason): void {
    const key = draftKey(target)
    const hadDraft = this.drafts.delete(key)
    this.continuations.delete(key)
    if (reason === 'ended' && !hadDraft) return
    const cleared = { workspaceId: target.workspaceId, tileId: target.tileId }
    for (const listener of [...this.listeners]) {
      try { listener(cleared, reason) } catch { /* A listener must not affect terminal input. */ }
    }
  }
}

export const terminalDraftTracker = new TerminalDraftTracker()
