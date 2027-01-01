import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Work } from '@shared/work'
import { workButtonClass, type WorkViewContext } from './shared'

function ImageDialog({ src, alt, onClose }: {
  src: string
  alt: string
  onClose: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      // Captured, so the same key press does not reach what is behind.
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={alt} className="relative flex min-h-0 min-w-0">
        <img src={src} alt={alt} className="max-h-[calc(100vh-3rem)] max-w-full rounded-lg object-contain" />
        <button
          ref={closeButtonRef}
          type="button"
          className={`${workButtonClass.icon} absolute right-2 top-2 border border-border-visible bg-bg-secondary`}
          aria-label={t('work.images.close')}
          title={t('work.images.close')}
          onClick={onClose}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  )
}

/** Images of the objective of a work; each one opens large. */
export function WorkImages({ context, work }: {
  context: WorkViewContext
  work: Work
}): React.ReactElement | null {
  const { t } = useTranslation()
  const { api } = context
  const images = work.images ?? []
  // Every snapshot brings new objects; the files only change with their paths.
  const files = images.map((image) => `${image.number}:${image.path}`).join('\n')
  const [previews, setPreviews] = useState<Record<number, string>>({})
  const [openNumber, setOpenNumber] = useState<number | null>(null)
  const close = useCallback(() => setOpenNumber(null), [])

  useEffect(() => {
    let active = true
    setPreviews({})
    for (const { number } of images) {
      void api.readImage(work.id, number).then((preview) => {
        if (active) setPreviews((current) => ({ ...current, [number]: preview }))
      }).catch(() => undefined)
    }
    return () => { active = false }
  }, [api, work.id, files])

  if (images.length === 0) return null
  const alt = (number: number) => `${t('agentsView.promptImageAlt')} ${number}`

  return (
    <>
      <ul className="my-2 flex flex-wrap gap-2">
        {images.map(({ number }) => (
          <li key={number}>
            <button
              type="button"
              className="relative flex h-24 min-w-24 max-w-full overflow-hidden rounded-lg border border-border-visible bg-bg-primary focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={t('work.images.open', { number })}
              disabled={!previews[number]}
              onClick={() => setOpenNumber(number)}
            >
              {previews[number] && <img src={previews[number]} alt={alt(number)} className="h-full max-w-48 object-cover" />}
              <span className="absolute bottom-1 left-1 rounded-sm bg-black/70 px-1 text-xs text-white">#{number}</span>
            </button>
          </li>
        ))}
      </ul>
      {openNumber !== null && previews[openNumber] && (
        <ImageDialog src={previews[openNumber]} alt={alt(openNumber)} onClose={close} />
      )}
    </>
  )
}
