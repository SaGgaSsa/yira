import React, { useId } from 'react'
import type { LucideIcon } from 'lucide-react'

// Shared look for every settings section, matching the Activity and Work screens.

const focusClass = 'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export const settingsButtonClass = `inline-flex shrink-0 items-center gap-2 rounded-full border border-border-visible px-3.5 py-1.5 text-sm text-text-primary transition-colors hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50 ${focusClass}`
export const settingsFieldClass = `rounded-lg border border-border-visible bg-bg-primary px-3 py-1.5 text-sm text-text-display ${focusClass}`
export const settingsCardClass = 'rounded-lg border border-border-subtle bg-bg-secondary'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  /** Only when no visible label is tied to the switch. */
  ariaLabel?: string
  id?: string
  describedBy?: string
}

export function Switch({ checked, onChange, disabled, ariaLabel, id, describedBy }: SwitchProps): React.ReactElement {
  return (
    <span className="relative inline-flex h-5 w-9 shrink-0">
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full border border-border-visible bg-bg-tertiary transition-colors peer-checked:border-accent peer-checked:bg-accent peer-disabled:opacity-40 peer-focus-visible:outline-solid peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
      />
      <span
        aria-hidden="true"
        className="absolute left-[3px] top-[3px] size-3.5 rounded-full bg-text-secondary transition-transform peer-checked:translate-x-4 peer-checked:bg-text-inverse peer-disabled:opacity-60"
      />
    </span>
  )
}

/** Titled card. Its direct children are rows split by a line. */
export function SettingsGroup({ title, description, action, children }: {
  title?: string
  description?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
}): React.ReactElement {
  const titleId = useId()
  return (
    <section aria-labelledby={title ? titleId : undefined}>
      {(title || description || action) && (
        <div className="mb-2 flex items-end justify-between gap-4">
          <div className="min-w-0">
            {title && <h2 id={titleId} className="nd-label text-text-secondary">{title}</h2>}
            {description && <p className="mt-1 text-xs leading-5 text-text-secondary">{description}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={`${settingsCardClass} divide-y divide-border`}>{children}</div>
    </section>
  )
}

interface SettingRowProps {
  title: string
  description?: React.ReactNode
  /** Image or icon before the text. */
  leading?: React.ReactNode
  /** Id of the control the title labels. */
  htmlFor?: string
  descriptionId?: string
  /** Control at the right end; it wraps below when it does not fit. */
  control?: React.ReactNode
  /** Extra content under the row, at full width. */
  children?: React.ReactNode
}

export function SettingRow({ title, description, leading, htmlFor, descriptionId, control, children }: SettingRowProps): React.ReactElement {
  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
          {leading}
          <div className="min-w-0">
            {htmlFor
              ? <label htmlFor={htmlFor} className="block text-sm text-text-display">{title}</label>
              : <div className="text-sm text-text-display">{title}</div>}
            {description && <div id={descriptionId} className="mt-0.5 text-xs leading-5 text-text-secondary">{description}</div>}
          </div>
        </div>
        {control}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </div>
  )
}

export function SwitchRow({ title, description, leading, checked, onChange, disabled, children }: {
  title: string
  description?: React.ReactNode
  leading?: React.ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  children?: React.ReactNode
}): React.ReactElement {
  const id = useId()
  const descriptionId = `${id}-description`
  return (
    <SettingRow
      title={title}
      description={description}
      descriptionId={descriptionId}
      leading={leading}
      htmlFor={id}
      control={(
        <Switch id={id} checked={checked} disabled={disabled} describedBy={description ? descriptionId : undefined} onChange={onChange} />
      )}
    >
      {children}
    </SettingRow>
  )
}

export interface SegmentedControlOption<Value extends string> {
  value: Value
  label: string
  icon?: LucideIcon
}

export function SegmentedControl<Value extends string>({ value, options, disabled = false, ariaLabel, onChange }: {
  value: Value
  options: ReadonlyArray<SegmentedControlOption<Value>>
  disabled?: boolean
  ariaLabel?: string
  onChange: (value: Value) => void
}): React.ReactElement {
  return (
    <div role="group" aria-label={ariaLabel} className="inline-flex flex-wrap rounded-full border border-border-visible p-0.5">
      {options.map(({ value: option, label, icon: Icon }) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          disabled={disabled}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${focusClass} ${
            value === option ? 'bg-text-primary text-text-inverse' : 'text-text-secondary hover:text-text-display'
          }`}
          onClick={() => onChange(option)}
        >
          {Icon && <Icon size={13} aria-hidden="true" />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  )
}
