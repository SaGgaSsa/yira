import React, { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  SelectMessage,
  SelectOption,
  SelectOptionList,
  SelectPopover,
  SelectSearchInput,
  useAnchoredPopover,
} from './SelectPopover'

export interface SelectMenuOption<Value extends string = string> {
  value: Value
  label: string
  /** Before the label. */
  icon?: React.ReactNode
  /** Secondary text on the right. */
  detail?: string
}

interface OptionMenuProps<Value extends string> {
  options: readonly SelectMenuOption<Value>[]
  selected: readonly Value[]
  /** Visible text of the button. */
  text: string
  /** Option the button stands for, to show its icon and detail. */
  current?: SelectMenuOption<Value>
  ariaLabel: string
  /** The menu stays open so several options can be picked. */
  multiple?: boolean
  disabled?: boolean
  className?: string
  onPick: (value: Value) => void
}

/** From this many options the menu gets a search field. */
const SEARCH_THRESHOLD = 9

function OptionMenu<Value extends string>({
  options,
  selected,
  text,
  current,
  ariaLabel,
  multiple = false,
  disabled = false,
  className = '',
  onPick,
}: OptionMenuProps<Value>): React.ReactElement {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const optionRefs = useRef<Array<HTMLDivElement | null>>([])
  const listboxId = `select-menu-${useId()}`
  const searchable = options.length >= SEARCH_THRESHOLD
  const normalizedQuery = query.trim().toLowerCase()
  const visible = options.filter((option) => option.label.toLowerCase().includes(normalizedQuery))

  const dismiss = useCallback(() => setIsOpen(false), [])
  const { triggerRef, popoverRef, position, measure } = useAnchoredPopover({
    isOpen,
    onDismiss: dismiss,
    width: 240,
    matchTriggerWidth: true,
    maxHeight: 320,
  })

  const close = (): void => {
    dismiss()
    triggerRef.current?.focus()
  }

  const open = (): void => {
    setQuery('')
    setActiveIndex(Math.max(0, options.findIndex((option) => selected.includes(option.value))))
    measure()
    setIsOpen(true)
  }

  const pick = (option: SelectMenuOption<Value>): void => {
    onPick(option.value)
    if (!multiple) close()
  }

  useLayoutEffect(() => {
    if (!isOpen) return
    if (searchable) searchRef.current?.focus()
    else popoverRef.current?.focus()
  }, [isOpen, popoverRef, searchable])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      // The menu lives at the end of the document: go on from the button instead.
      event.preventDefault()
      close()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (visible.length === 0) return
      const next = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length
      setActiveIndex(next)
      optionRefs.current[next]?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' || (event.key === ' ' && !searchable)) {
      event.preventDefault()
      if (visible[activeIndex]) pick(visible[activeIndex])
    }
  }

  const activeId = visible[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`inline-flex max-w-full min-w-0 items-center justify-between gap-2 rounded-full border border-border-visible bg-bg-primary px-3.5 py-1.5 text-sm text-text-primary transition-colors hover:border-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
        disabled={disabled}
        aria-label={`${ariaLabel}: ${text}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        onClick={() => (isOpen ? close() : open())}
      >
        {current?.icon || current?.detail ? (
          <span className="flex min-w-0 items-center gap-2">
            {current.icon}
            <span className="min-w-0 truncate text-left">{text}</span>
            {current.detail && <span className="shrink-0 text-xs text-text-secondary">{current.detail}</span>}
          </span>
        ) : <span className="min-w-0 truncate text-left">{text}</span>}
        <ChevronDown size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
      </button>

      {isOpen && position && (
        <SelectPopover
          ref={popoverRef}
          position={position}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          aria-multiselectable={multiple || undefined}
          aria-activedescendant={searchable ? undefined : activeId}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
        >
          {searchable && (
            <SelectSearchInput
              ref={searchRef}
              value={query}
              placeholder={t('common.search')}
              aria-label={t('common.search')}
              aria-controls={listboxId}
              aria-activedescendant={activeId}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
            />
          )}
          <SelectOptionList>
            {visible.length === 0 && <SelectMessage>{t('common.noResults')}</SelectMessage>}
            {visible.map((option, index) => (
              <SelectOption
                key={option.value}
                ref={(element) => { optionRefs.current[index] = element }}
                id={`${listboxId}-option-${index}`}
                highlighted={index === activeIndex}
                selected={selected.includes(option.value)}
                icon={option.icon}
                meta={option.detail}
                onHover={() => setActiveIndex(index)}
                onSelect={() => pick(option)}
              >
                {option.label}
              </SelectOption>
            ))}
          </SelectOptionList>
        </SelectPopover>
      )}
    </>
  )
}

/** Single choice. Use it instead of a native `select`, whose list does not follow the theme. */
export function SelectMenu<Value extends string>({ value, options, placeholder = '', ariaLabel, disabled, className, onChange }: {
  value: Value
  options: readonly SelectMenuOption<Value>[]
  /** Shown when no option has the value. */
  placeholder?: string
  ariaLabel: string
  disabled?: boolean
  className?: string
  onChange: (value: Value) => void
}): React.ReactElement {
  const current = options.find((option) => option.value === value)
  return (
    <OptionMenu
      options={options}
      selected={[value]}
      text={current?.label ?? placeholder}
      current={current}
      ariaLabel={ariaLabel}
      disabled={disabled}
      className={className}
      onPick={onChange}
    />
  )
}

/** Several choices. The button text is fixed, so the caller shows what is chosen. */
export function MultiSelectMenu<Value extends string>({ values, options, text, ariaLabel, onChange }: {
  values: readonly Value[]
  options: readonly SelectMenuOption<Value>[]
  text: string
  ariaLabel: string
  onChange: (values: Value[]) => void
}): React.ReactElement {
  return (
    <OptionMenu
      multiple
      options={options}
      selected={values}
      text={text}
      ariaLabel={ariaLabel}
      onPick={(value) => onChange(
        values.includes(value) ? values.filter((candidate) => candidate !== value) : [...values, value],
      )}
    />
  )
}
