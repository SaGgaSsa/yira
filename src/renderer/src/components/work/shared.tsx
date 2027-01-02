import React, { useId, useState } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentActiveSession, AgentProvider, WorkSettings } from '@shared/types'
import { isBotAvailableInWorkspace, type BotDefinition } from '@shared/bots'
import type { Environment } from '@shared/environments'
import type { Work, WorkDecision, WorkMessage, WorkNotDone, WorkQuestion, WorkSessionOpenInput, WorkSnapshot } from '@shared/work'
import { assignedBotId, type WorkBotStage } from '@shared/workBots'
import type { WorkApi } from '@shared/workApi'
import { entryWorkspaceIds } from '@shared/workEarlier'
import { agentProviderDetails } from '../AgentUsageIndicator'
import { BotAvatar } from '../botVisuals'
import { SelectMenu, type SelectMenuOption } from '../SelectMenu'
import { requestConfirm, requestPrompt } from '../AppDialogHost'
import { findLiveSession, formatWorkTime, undeliveredMessages, type WorkTone } from '@/utils/workView'

export interface NewWorkDraft {
  title: string
  objective: string
  workspaceIds: string[]
  /** Pending entries already marked. */
  pendingIds?: string[]
}

export interface NewTaskDraft {
  title: string
  description: string
  workspaceId?: string
  /** Pending entry the task applies. */
  pendingId?: string
}

/** What to show first in the page of a work. */
export interface WorkFocus {
  taskId?: string
  newTask?: NewTaskDraft
}

/** What every Work page needs. */
export interface WorkViewContext {
  api: WorkApi
  snapshot: WorkSnapshot
  now: number
  workspaces: readonly { id: string; name: string }[]
  workspaceName: (workspaceId: string) => string
  sessions: readonly AgentActiveSession[]
  providers: readonly AgentProvider[]
  bots: readonly BotDefinition[]
  /** The ones saved in Settings. */
  environments: readonly Environment[]
  /** Without DBX there are no databases to choose for a work. */
  dbxEnabled: boolean
  defaults: Omit<WorkSettings, 'enabled'>
  run: (action: () => Promise<unknown>) => Promise<boolean>
  onOpenSession: (workspaceId: string, tileId: string) => void
  openWork: (workId: string, focus?: WorkFocus) => void
  openList: () => void
  /** Opens the page that asks which pending entries were done, to finish the work. */
  finishWork: (workId: string) => void
  /** Opens the new work form already filled. */
  createWorkFrom: (draft: NewWorkDraft) => void
}

const focusClass = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const buttonClass = `border px-3.5 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${focusClass}`
const pillClass = `inline-flex shrink-0 items-center gap-1.5 rounded-full ${buttonClass}`
/** An option of a question can take several lines, so it is not a pill and its text flows. */
const answerClass = `max-w-full break-words rounded-2xl text-left text-text-primary hover:bg-hover-bg ${buttonClass}`

export const workButtonClass = {
  primary: `${pillClass} border-accent bg-accent font-semibold text-text-inverse disabled:border-border-visible disabled:bg-bg-tertiary disabled:text-text-secondary`,
  secondary: `${pillClass} border-border-visible text-text-primary hover:bg-hover-bg`,
  /** Goes to what waits for the user. */
  warning: `${pillClass} border-warning text-warning hover:bg-warning/10`,
  danger: `${pillClass} border-danger/50 text-danger hover:bg-danger/10`,
  /** Secondary actions inside a row or a card. */
  small: `shrink-0 rounded-full border border-border-visible px-3 py-1 text-sm text-text-primary transition-colors hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-60 ${focusClass}`,
  icon: `inline-flex size-7 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-hover-bg hover:text-text-display ${focusClass}`,
}

export const linkClass = 'text-left text-text-primary underline decoration-border-visible underline-offset-4 hover:decoration-text-primary focus-visible:outline-2 focus-visible:outline-accent'

export const workFieldClass = `w-full rounded-lg border border-border-visible bg-bg-secondary px-3 py-2 text-base text-text-display disabled:opacity-60 ${focusClass}`

export const workToneClass: Record<WorkTone, string> = {
  accent: 'text-accent',
  warning: 'text-warning',
  success: 'text-success',
  danger: 'text-danger',
  muted: 'text-text-secondary',
}

export function WorkspaceChip({ name }: { name: string }): React.ReactElement {
  return (
    <span className="max-w-[160px] shrink-0 truncate rounded-full border border-border-visible px-2 py-0.5 text-xs text-text-secondary">
      {name}
    </span>
  )
}

/** One of the choices made in a form, with the button that takes it out. */
export function RemovableChip({ name, removeLabel, onRemove }: {
  name: string
  removeLabel: string
  onRemove: () => void
}): React.ReactElement {
  return (
    <span className="inline-flex min-w-0 max-w-60 items-center gap-1 rounded-full border border-border-visible bg-bg-tertiary py-1 pl-3 pr-1.5 text-base text-text-primary">
      <span className="min-w-0 truncate" title={name}>{name}</span>
      <button
        type="button"
        aria-label={removeLabel}
        className="shrink-0 rounded-full p-0.5 text-text-secondary hover:text-text-display focus-visible:outline-2 focus-visible:outline-accent"
        onClick={onRemove}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </span>
  )
}

/** Task or work, workspaces, stage, areas and time an entry comes from. */
export function EntrySource({ context, entry, hideStage, hideTime, children }: {
  context: WorkViewContext
  entry: WorkDecision | WorkNotDone
  hideStage?: boolean
  hideTime?: boolean
  children?: React.ReactNode
}): React.ReactElement {
  const { t } = useTranslation()
  const work = context.snapshot.works.find((candidate) => candidate.id === entry.workId)
  const task = context.snapshot.tasks.find((candidate) => candidate.id === entry.taskId)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
      {children}
      {task ? (
        <button type="button" className={`${linkClass} min-w-0 break-words`} onClick={() => context.openWork(task.workId, { taskId: task.id })}>
          {task.id}: {task.title}
        </button>
      ) : work && (
        <button type="button" className={`${linkClass} min-w-0 break-words`} onClick={() => context.openWork(work.id)}>{work.title}</button>
      )}
      {entryWorkspaceIds(context.snapshot, entry).map((id) => <WorkspaceChip key={id} name={context.workspaceName(id)} />)}
      {!hideStage && <span>{t(`work.stages.${entry.stage}`)}</span>}
      {'state' in entry && entry.areas && entry.areas.length > 0 && (
        <span>{t('work.decisions.areas', { areas: entry.areas.join(', ') })}</span>
      )}
      {!hideTime && <span className="tabular-nums">{formatWorkTime(entry.createdAt)}</span>}
    </div>
  )
}

export function SectionLabel({ children }: { children: React.ReactNode }): React.ReactElement {
  return <h2 className="text-base font-semibold text-text-display">{children}</h2>
}

export function BackButton({ onClick }: { onClick: () => void }): React.ReactElement {
  const { t } = useTranslation()
  const label = t('work.backToWorks')
  return (
    <button type="button" className={workButtonClass.icon} aria-label={label} title={label} onClick={onClick}>
      <ArrowLeft size={14} aria-hidden="true" />
    </button>
  )
}

/** Top bar of a page of one work, like the header of a settings section. */
export function WorkPageHeader({ onBack, title, details, children }: {
  onBack: () => void
  title: string
  /** Next to the title: workspaces and state. */
  details?: React.ReactNode
  /** At the right end. */
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-6 py-2.5">
      <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="-ml-2 inline-flex"><BackButton onClick={onBack} /></span>
          <h1 className="min-w-0 break-words text-xl font-semibold text-text-display">{title}</h1>
        </div>
        {details}
      </div>
      {children}
    </header>
  )
}

/** Asks for a text and returns it trimmed; null when the user cancels. */
export async function askText(title: string, message: string, confirmLabel?: string): Promise<string | null> {
  const value = await requestPrompt({ title, message, confirmLabel, multiline: true })
  return value === null ? null : value.trim() || null
}

export function botOption(bot: BotDefinition): SelectMenuOption {
  return {
    value: bot.id,
    label: bot.name,
    icon: <BotAvatar icon={bot.icon} color={bot.color} size={18} />,
    detail: agentProviderDetails[bot.provider].label,
  }
}

/**
 * Who opens a session of a stage: a bot available in the workspace or a regular agent. The one chosen here,
 * else the bot of the stage, else the default agent of Settings, else the first enabled.
 */
export function useSessionChoice(
  context: WorkViewContext,
  work: Pick<Work, 'bots'>,
  stage: WorkBotStage,
  workspaceId: string,
): {
  /** Null while there is nobody to open it with. */
  session: Pick<WorkSessionOpenInput, 'botId' | 'provider'> | null
  blocker: 'work.session.noProvider' | 'work.session.botUnavailable' | null
  /** Null when there is nothing to choose. */
  menu: React.ReactElement | null
} {
  const { t } = useTranslation()
  const [choice, setChoice] = useState<string | null>(null)
  const { providers, defaults } = context
  const bots = context.bots.filter((bot) => providers.includes(bot.provider) && isBotAvailableInWorkspace(bot, workspaceId))
  const options: SelectMenuOption[] = [
    ...bots.map(botOption),
    ...providers.map((item) => ({ value: item, label: agentProviderDetails[item].label })),
  ]
  const offered = (value: string | null | undefined) => options.some((option) => option.value === value)
  const preferred = assignedBotId(work.bots, stage, workspaceId)
    ?? (defaults.defaultProvider && providers.includes(defaults.defaultProvider) ? defaults.defaultProvider : providers[0])
  const value = choice && offered(choice) ? choice : preferred
  // The bot of the stage may not be available: then the user chooses who does it.
  const chosen = offered(value) ? value : undefined
  const session = chosen === undefined
    ? null
    : bots.some((bot) => bot.id === chosen) ? { botId: chosen } : { provider: chosen as AgentProvider }
  const menu = options.length > 1 || (!session && options.length > 0) ? (
    <SelectMenu
      ariaLabel={t('work.session.who')}
      placeholder={t('work.session.choose')}
      className="max-w-60"
      value={chosen ?? ''}
      options={options}
      onChange={setChoice}
    />
  ) : null
  const blocker = providers.length === 0 ? 'work.session.noProvider' : session ? null : 'work.session.botUnavailable'
  return { session, blocker, menu }
}

interface SessionLauncherProps {
  context: WorkViewContext
  work: Pick<Work, 'bots'>
  stage: WorkBotStage
  /** Where the session runs; the design runs in the first one of the work. */
  workspaceId: string
  input: Pick<WorkSessionOpenInput, 'workId' | 'taskId'>
  label: string
  allowWorktree?: boolean
  primary?: boolean
}

/** Opens a new agent session and goes to it. */
export function SessionLauncher({ context, work, stage, workspaceId, input, label, allowWorktree, primary }: SessionLauncherProps): React.ReactElement {
  const { t } = useTranslation()
  const id = useId()
  const [worktree, setWorktree] = useState(context.defaults.worktree)
  const [opening, setOpening] = useState(false)
  const { session, blocker, menu } = useSessionChoice(context, work, stage, workspaceId)

  const open = async () => {
    setOpening(true)
    await context.run(async () => {
      const result = await context.api.openSession({
        ...input,
        ...session,
        ...(allowWorktree && worktree ? { worktree: true } : {}),
      })
      context.onOpenSession(result.workspaceId, result.tileId)
    })
    setOpening(false)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {menu}
      {allowWorktree && (
        <label htmlFor={id} className="flex items-center gap-1.5 text-sm text-text-secondary">
          <input id={id} type="checkbox" checked={worktree} onChange={(event) => setWorktree(event.target.checked)} />
          {t('work.session.worktree')}
        </label>
      )}
      <button
        type="button"
        className={primary ? workButtonClass.primary : workButtonClass.secondary}
        disabled={opening || !session}
        onClick={() => { void open() }}
      >
        {label}
      </button>
      {blocker && <span className="text-sm text-text-secondary">{t(blocker)}</span>}
    </div>
  )
}

/** A pending question with its options as buttons. */
function QuestionAnswers({ context, question }: {
  context: WorkViewContext
  question: WorkQuestion
}): React.ReactElement {
  const { t } = useTranslation()
  const answer = (value: string) => context.run(() => context.api.answerQuestion(question.id, value))
  const other = async () => {
    const value = await askText(t('work.prompt.answerTitle'), question.text)
    if (value) await answer(value)
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={question.text}>
      {question.options.map((option) => {
        const recommended = option === question.recommended
        return (
          <button
            key={option}
            type="button"
            className={`${answerClass} ${recommended ? 'border-warning' : 'border-border-visible'}`}
            onClick={() => { void answer(option) }}
          >
            {option}
            {recommended && <span className="ml-1.5 text-warning">({t('work.pending.recommended')})</span>}
          </button>
        )
      })}
      <button type="button" className={workButtonClass.small} onClick={() => { void other() }}>
        {t('work.pending.otherAnswer')}
      </button>
    </div>
  )
}

/** An open question with its whole context, where it is answered. */
export function QuestionCard({ context, question, children }: {
  context: WorkViewContext
  question: WorkQuestion
  /** Secondary text about the question. */
  children?: React.ReactNode
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/5 p-4">
      <h3 className="break-words text-base font-semibold text-text-display">{question.text}</h3>
      {question.context && <p className="whitespace-pre-wrap break-words text-base text-text-primary">{question.context}</p>}
      {children && <p className="text-sm text-text-secondary">{children}</p>}
      <QuestionAnswers context={context} question={question} />
    </div>
  )
}

/** Text that did not reach its session yet. It can be forced only while that session is alive. */
export function UndeliveredMessage({ context, message }: {
  context: WorkViewContext
  message: WorkMessage
}): React.ReactElement {
  const { t } = useTranslation()
  const work = context.snapshot.works.find((candidate) => candidate.id === message.workId)
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <h3 className="text-base font-semibold text-warning">
        {t(message.questionId ? 'work.messages.undeliveredAnswer' : 'work.messages.undelivered')}
        <span className="ml-2 text-sm font-normal text-text-secondary">{work?.title}</span>
      </h3>
      <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-text-secondary">{message.text}</p>
      {findLiveSession(message, context.sessions) ? (
        <button
          type="button"
          className={workButtonClass.secondary}
          onClick={() => { void context.run(() => context.api.deliverMessage(message.id)) }}
        >
          {t('work.messages.sendAnyway')}
        </button>
      ) : (
        <p className="text-sm text-text-secondary">{t('work.messages.sessionClosed')}</p>
      )}
    </div>
  )
}

export function UndeliveredMessages({ context, workId }: {
  context: WorkViewContext
  workId: string
}): React.ReactElement | null {
  const messages = undeliveredMessages(context.snapshot, context.sessions, context.now, workId)
  if (messages.length === 0) return null

  return (
    <ul className="flex flex-col gap-2">
      {messages.map((message) => (
        <li key={message.id} className="rounded-lg border border-warning/40 p-3">
          <UndeliveredMessage context={context} message={message} />
        </li>
      ))}
    </ul>
  )
}

/** Page with a side column; they stack when the area is narrow. */
export function WorkPageLayout({ header, children, aside, asideLabel }: {
  header: React.ReactNode
  children: React.ReactNode
  aside: React.ReactNode
  asideLabel: string
}): React.ReactElement {
  return (
    <>
      {header}
      <div className="min-h-0 flex-1 overflow-y-auto @3xl:flex @3xl:overflow-hidden">
        <div className="flex min-w-0 flex-col gap-6 px-6 py-5 @3xl:flex-1 @3xl:overflow-y-auto">{children}</div>
        <aside
          aria-label={asideLabel}
          className="flex flex-col gap-6 border-t border-border bg-bg-secondary p-5 @3xl:w-[340px] @3xl:shrink-0 @3xl:overflow-y-auto @3xl:border-l @3xl:border-t-0"
        >
          {aside}
        </aside>
      </div>
    </>
  )
}

export function DiscardWorkButton({ context, workId }: {
  context: WorkViewContext
  workId: string
}): React.ReactElement {
  const { t } = useTranslation()
  const discard = async () => {
    const reason = await askText(
      t('work.prompt.discardWorkTitle'),
      t('work.prompt.discardWorkReason'),
      t('work.prompt.discard'),
    )
    if (reason && await context.run(() => context.api.discardWork(workId, reason))) context.openList()
  }
  return (
    <button type="button" className={workButtonClass.danger} onClick={() => { void discard() }}>
      {t('work.detail.discardWork')}
    </button>
  )
}

/** The action that finishes a work, once nothing is left in it. */
export function MarkDoneButton({ context, work, disabled, describedBy }: {
  context: WorkViewContext
  work: { id: string; title: string }
  disabled?: boolean
  describedBy?: string
}): React.ReactElement {
  const { t } = useTranslation()
  const markDone = async () => {
    // With pending entries in it, the work is finished on a page that asks about them.
    if (context.snapshot.includes.some((include) => include.workId === work.id && !include.doneAt)) {
      context.finishWork(work.id)
      return
    }
    const confirmed = await requestConfirm({
      title: t('work.prompt.closeTitle'),
      message: t('work.prompt.closeMessage', { title: work.title }),
      confirmLabel: t('work.prompt.closeConfirm'),
    })
    if (confirmed) await context.run(() => context.api.closeWork(work.id))
  }
  return (
    <button
      type="button"
      className={disabled ? workButtonClass.secondary : workButtonClass.primary}
      disabled={disabled}
      aria-describedby={describedBy}
      onClick={() => { void markDone() }}
    >
      {t('work.detail.closeWork')}
    </button>
  )
}
