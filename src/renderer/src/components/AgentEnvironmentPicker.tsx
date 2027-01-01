import React, { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Database } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ENVIRONMENT_LIMITS } from '@shared/environments'
import type { Environment } from '@shared/environments'
import {
  SelectMessage,
  SelectOption,
  SelectOptionList,
  SelectPopover,
  SelectSeparator,
  useAnchoredPopover,
} from './SelectPopover'

interface AgentEnvironmentPickerProps {
  /** The ones of the chosen workspace. */
  environments: Environment[]
  selectedIds: string[]
  disabled?: boolean
  /** Small button of a tile header; without text it shows only the icon. */
  compact?: { text: string }
  /** The choice is kept in the menu until its button applies it. */
  confirm?: { hint: string; action: string; onConfirm: (environmentIds: string[]) => void }
  /** Why the choice cannot be changed; the button then only shows it. */
  lockedTitle?: string
  /** Called on every pick, without `confirm`. */
  onChange?: (environmentIds: string[]) => void
}

/** Environments one agent session can query; the last row chooses none. */
export function AgentEnvironmentPicker({
  environments,
  selectedIds,
  disabled = false,
  compact,
  confirm,
  lockedTitle,
  onChange,
}: AgentEnvironmentPickerProps): React.ReactElement {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const listRef = useRef<HTMLDivElement | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const listboxId = `agent-environment-picker-${useId()}`
  const dismiss = useCallback(() => setIsOpen(false), [])
  const { triggerRef, popoverRef, position, measure } = useAnchoredPopover({
    isOpen,
    onDismiss: dismiss,
    width: 420,
    maxHeight: 360,
  })

  useLayoutEffect(() => {
    if (isOpen) (listRef.current ?? popoverRef.current)?.focus()
  }, [isOpen, popoverRef])

  const close = (): void => {
    dismiss()
    triggerRef.current?.focus()
  }

  // Ids that cannot be chosen any more are left behind, which is also a change.
  const chosen = confirm ? draft : selectedIds
  const changed = draft.length !== selectedIds.length || draft.some((id) => !selectedIds.includes(id))
  const choose = (environmentIds: string[]): void => {
    if (confirm) setDraft(environmentIds)
    else onChange?.(environmentIds)
  }

  const open = (): void => {
    setDraft(selectedIds.filter((id) => environments.some((environment) => environment.id === id)))
    setActiveIndex(0)
    measure()
    setIsOpen(true)
  }

  const full = chosen.length >= ENVIRONMENT_LIMITS.perSession
  const isDisabled = (id: string): boolean => full && !chosen.includes(id)
  const noneIndex = environments.length

  const pick = (index: number): void => {
    const environment = environments[index]
    if (!environment) {
      choose([])
      if (!confirm) close()
    } else if (!isDisabled(environment.id)) {
      choose(chosen.includes(environment.id)
        ? chosen.filter((id) => id !== environment.id)
        : [...chosen, environment.id])
    }
  }

  const apply = (): void => {
    close()
    // In the order of the settings.
    confirm?.onConfirm(environments.filter(({ id }) => draft.includes(id)).map(({ id }) => id))
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      // The button under the list is reached with Tab.
      const inList = event.target === listRef.current
      if (confirm && (inList ? changed && !event.shiftKey : event.shiftKey)) return
      // The menu lives at the end of the document: go on from the button instead.
      event.preventDefault()
      close()
    } else if (confirm && event.target !== listRef.current) {
      return
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const count = environments.length + 1
      setActiveIndex((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + count) % count)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(activeIndex)
    }
  }

  const names = compact
    ? compact.text
    : environments
      .filter((environment) => selectedIds.includes(environment.id))
      .map((environment) => environment.name)
      .join(', ')
  const label = names || t('environments.none')
  const colors = names
    ? 'border-accent bg-accent-subtle text-text-display'
    : 'border-border-visible bg-bg-primary text-text-primary hover:bg-hover-bg'
  const shape = compact
    ? `h-6 min-w-0 gap-1 text-xs ${names ? 'max-w-full px-2' : 'w-6 shrink-0 justify-center'}`
    : 'h-9 w-fit max-w-full min-w-0 shrink-0 gap-2 px-3 text-sm leading-5'

  const options = (
    <SelectOptionList>
      {environments.map((environment, index) => (
        <SelectOption
          key={environment.id}
          id={`${listboxId}-option-${index}`}
          highlighted={index === activeIndex}
          selected={chosen.includes(environment.id)}
          disabled={isDisabled(environment.id)}
          meta={t('environments.connectionMeta', { connection: environment.connectionName })}
          onHover={() => setActiveIndex(index)}
          onSelect={() => pick(index)}
        >
          {environment.name}
        </SelectOption>
      ))}
      {full && (
        <SelectMessage>{t('environments.pickerLimit', { max: ENVIRONMENT_LIMITS.perSession })}</SelectMessage>
      )}
      <SelectSeparator />
      <SelectOption
        id={`${listboxId}-option-${noneIndex}`}
        highlighted={activeIndex === noneIndex}
        selected={chosen.length === 0}
        onHover={() => setActiveIndex(noneIndex)}
        onSelect={() => pick(noneIndex)}
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{t('environments.noneOption')}</span>
          <span className="truncate text-xs text-text-secondary">{t('environments.noneOptionHint')}</span>
        </span>
      </SelectOption>
    </SelectOptionList>
  )
  const listboxProps = {
    role: 'listbox',
    'aria-label': t('environments.picker'),
    'aria-multiselectable': true,
    'aria-activedescendant': `${listboxId}-option-${activeIndex}`,
  } as const

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`inline-flex items-center rounded-full border outline-hidden transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${shape} ${colors} ${
          lockedTitle ? 'cursor-default' : ''
        }`}
        aria-label={`${t('environments.picker')}: ${label}`}
        aria-haspopup={lockedTitle ? undefined : confirm ? 'dialog' : 'listbox'}
        aria-controls={isOpen ? listboxId : undefined}
        aria-expanded={lockedTitle ? undefined : isOpen}
        aria-disabled={lockedTitle ? true : undefined}
        title={lockedTitle ?? (compact ? `${t('environments.picker')}: ${label}` : undefined)}
        disabled={disabled}
        onClick={() => {
          if (lockedTitle) return
          if (isOpen) close()
          else open()
        }}
      >
        {(!compact || !names) && <Database size={compact ? 12 : 13} className="shrink-0 text-text-secondary" aria-hidden="true" />}
        {(!compact || names) && <span className={`truncate text-left ${compact ? 'min-w-0 max-w-54' : 'max-w-70'}`}>{label}</span>}
        {(!compact || names) && !lockedTitle && (
          <ChevronDown size={compact ? 12 : 13} className="shrink-0 text-text-secondary" aria-hidden="true" />
        )}
      </button>

      {isOpen && position && !confirm && (
        <SelectPopover
          ref={popoverRef}
          position={position}
          id={listboxId}
          {...listboxProps}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
        >
          {options}
        </SelectPopover>
      )}

      {isOpen && position && confirm && (
        <SelectPopover
          ref={popoverRef}
          position={position}
          id={listboxId}
          role="dialog"
          aria-label={t('environments.picker')}
          onKeyDown={handleKeyDown}
        >
          <div ref={listRef} className="flex min-h-0 flex-1 flex-col outline-hidden" tabIndex={0} {...listboxProps}>
            {options}
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2 border-t border-border-visible px-3 py-2">
            <p id={`${listboxId}-hint`} className="text-xs leading-5 text-text-secondary">{confirm.hint}</p>
            <button
              type="button"
              className="rounded-full border border-text-display px-3 py-1 text-xs text-text-display transition-colors hover:bg-hover-bg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
              aria-describedby={`${listboxId}-hint`}
              disabled={!changed}
              onClick={apply}
            >
              {confirm.action}
            </button>
          </div>
        </SelectPopover>
      )}
    </>
  )
}
