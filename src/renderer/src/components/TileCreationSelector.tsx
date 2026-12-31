import type { LucideIcon } from 'lucide-react'
import { Terminal, Bot, StickyNote, Globe, Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export interface TileCreationAvailability {
  canCreateAgent?: boolean
  canCreateNote: boolean
  canCreateBrowser: boolean
  canCreateTimer: boolean
}

export interface TileCreationSelectorProps extends TileCreationAvailability {
  onCreateTerminal: () => void
  onCreateAgent?: () => void
  onCreateNote: () => void
  onCreateBrowser: () => void
  onCreateTimer: () => void
  className?: string
}

export interface TileCreationAction {
  id: 'terminal' | 'agent' | 'note' | 'browser' | 'timer'
  icon: LucideIcon
  label: string
  title: string
  disabled: boolean
  onClick: () => void
}

type TileCreationActionInput = TileCreationAvailability & Partial<Omit<TileCreationSelectorProps, keyof TileCreationAvailability | 'className'>>
type Translate = (key: string, fallback: string) => string

const noop = () => {}

export function getTileCreationActions(input: TileCreationActionInput, translate?: Translate): TileCreationAction[] {
  const text = (key: string, fallback: string) => translate?.(key, fallback) ?? fallback
  const actions: TileCreationAction[] = [
    {
      id: 'terminal',
      icon: Terminal,
      label: text('tile.terminal', 'Terminal'),
      title: text('tile.newTerminal', 'New terminal'),
      disabled: false,
      onClick: input.onCreateTerminal ?? noop,
    },
  ]

  if (input.canCreateAgent) {
    actions.push({
      id: 'agent',
      icon: Bot,
      label: text('tile.agent', 'Agent'),
      title: text('tile.newAgent', 'New agent'),
      disabled: false,
      onClick: input.onCreateAgent ?? noop,
    })
  }

  if (input.canCreateNote) {
    actions.push({
      id: 'note',
      icon: StickyNote,
      label: text('tile.note', 'Note'),
      title: text('tile.newNote', 'New note'),
      disabled: false,
      onClick: input.onCreateNote ?? noop,
    })
  }

  if (input.canCreateBrowser) {
    actions.push({
      id: 'browser',
      icon: Globe,
      label: text('tile.browser', 'Browser'),
      title: text('tile.newBrowser', 'New browser'),
      disabled: false,
      onClick: input.onCreateBrowser ?? noop,
    })
  }

  if (input.canCreateTimer) {
    actions.push({
      id: 'timer',
      icon: Clock,
      label: text('tile.timer', 'Timer'),
      title: text('tile.newTimer', 'New timer'),
      disabled: false,
      onClick: input.onCreateTimer ?? noop,
    })
  }

  return actions
}

export function TileCreationSelector({ className, ...input }: TileCreationSelectorProps): React.ReactElement {
  const { t } = useTranslation()
  return (
    <div className={`grid grid-cols-2 gap-2 ${className ?? ''}`}>
      {getTileCreationActions(input, (key, fallback) => t(key, { defaultValue: fallback })).map((action) => {
        const Icon = action.icon

        return (
          <button
            key={action.id}
            className="nd-panel-raised flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl px-2 text-text-secondary transition-colors hover:text-text-display disabled:cursor-not-allowed disabled:opacity-40"
            onClick={action.onClick}
            disabled={action.disabled}
            title={action.title}
          >
            <Icon size={15} />
            <span className="nd-label">{action.label}</span>
          </button>
        )
      })}
    </div>
  )
}
