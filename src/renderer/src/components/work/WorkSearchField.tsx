import React from 'react'
import { Search } from 'lucide-react'

/** Search box of the Work lists. Escape empties it. */
export function WorkSearchField({ label, value, onChange, className = '' }: {
  label: string
  value: string
  onChange: (value: string) => void
  className?: string
}): React.ReactElement {
  return (
    <label className={`relative block max-w-full ${className}`}>
      <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-disabled" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !value) return
          event.preventDefault()
          event.stopPropagation()
          onChange('')
        }}
        placeholder={label}
        aria-label={label}
        className="w-full rounded-full border border-border-visible bg-bg-primary py-2 pl-9 pr-3 text-sm text-text-display outline-hidden placeholder:text-text-disabled focus:border-text-secondary"
      />
    </label>
  )
}
