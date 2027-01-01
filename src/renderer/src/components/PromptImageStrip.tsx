import React from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PromptImagePreview } from '@/hooks/usePromptImages'

/** Thumbnails of the images attached to a text being written. */
export function PromptImageStrip({ images, disabled, onRemove }: {
  images: readonly PromptImagePreview[]
  disabled: boolean
  onRemove: (id: number) => void
}): React.ReactElement | null {
  const { t } = useTranslation()
  if (images.length === 0) return null

  return (
    <div className="flex shrink-0 flex-wrap gap-2 pt-1">
      {images.map((image) => (
        <div
          key={image.id}
          className="relative h-12 w-12 shrink-0 rounded-lg border border-border-visible bg-bg-primary"
          aria-busy={image.path === null}
        >
          {image.preview && (
            <img
              src={image.preview}
              alt={`${t('agentsView.promptImageAlt')} ${image.number}`}
              className={`h-full w-full rounded-lg object-cover ${
                image.path === null ? 'opacity-50' : ''
              }`}
            />
          )}
          <span className="pointer-events-none absolute bottom-0.5 left-0.5 rounded-sm bg-black/70 px-1 text-[10px] leading-4 text-white">
            #{image.number}
          </span>
          <button
            type="button"
            className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-border-visible bg-bg-secondary text-text-secondary shadow-sm transition-colors hover:bg-hover-bg hover:text-text-display"
            aria-label={`${t('agentsView.removePromptImage')} ${image.number}`}
            disabled={disabled}
            onClick={() => onRemove(image.id)}
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  )
}
