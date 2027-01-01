import { useCallback, useEffect, useRef, useState } from 'react'
import type React from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentPromptImageAttachment, AgentPromptImageMimeType } from '@shared/types'
import {
  insertPromptImageReferences,
  removePromptImageReference,
} from '@/utils/agentPromptImages'

const MAX_PROMPT_IMAGE_COUNT = 10
const MAX_PROMPT_IMAGE_SIZE = 10 * 1024 * 1024

export interface PromptImagePreview {
  id: number
  /** Shown in the prompt as `[Image #number]`. */
  number: number
  /** Data URL; empty while it is not known. */
  preview: string
  /** Null while it is being saved. */
  path: string | null
}

interface ClipboardPromptImage {
  file: File
  mimeType: AgentPromptImageMimeType
}

interface UsePromptImagesOptions {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  text: string
  setText: React.Dispatch<React.SetStateAction<string>>
  setError: (message: string | null) => void
  /** Already saved ones, read once on mount. */
  initialImages?: readonly AgentPromptImageAttachment[]
  /** Preview of one of the initial images. */
  loadPreview?: (number: number) => Promise<string>
  /** Images whose references would not fit are not attached. */
  maxTextLength?: number
  /** Numbers the text already cites are not given to a new image. */
  skipCitedNumbers?: boolean
}

function getPromptImageMimeType(mimeType: string): AgentPromptImageMimeType | null {
  switch (mimeType) {
    case 'image/png':
    case 'image/jpeg':
    case 'image/gif':
    case 'image/webp':
      return mimeType
    default:
      return null
  }
}

function getClipboardPromptImages(clipboardData: DataTransfer): ClipboardPromptImage[] {
  const itemImages = Array.from(clipboardData.items ?? []).flatMap((item) => {
    if (item.kind !== 'file') return []
    const mimeType = getPromptImageMimeType(item.type)
    const file = mimeType ? item.getAsFile() : null
    return file && mimeType ? [{ file, mimeType }] : []
  })
  if (itemImages.length > 0) return itemImages

  return Array.from(clipboardData.files ?? []).flatMap((file) => {
    const mimeType = getPromptImageMimeType(file.type)
    return mimeType ? [{ file, mimeType }] : []
  })
}

function readImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Could not read image preview'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image preview'))
    reader.readAsDataURL(file)
  })
}

function citedImageNumbers(text: string): number[] {
  return Array.from(text.matchAll(/\[Image #(\d+)\]/g), (match) => Number(match[1]))
}

/** Images pasted into a textarea, each one cited in its text. */
export function usePromptImages({
  textareaRef,
  text,
  setText,
  setError,
  initialImages = [],
  loadPreview,
  maxTextLength,
  skipCitedNumbers,
}: UsePromptImagesOptions) {
  const { t } = useTranslation()
  const [initial] = useState<PromptImagePreview[]>(() => initialImages.map((image, index) => (
    { id: index + 1, number: image.number, preview: '', path: image.path }
  )))
  const [images, setImages] = useState(initial)
  const imagesRef = useRef(initial)
  const idRef = useRef(initial.length)
  const numberRef = useRef(Math.max(0, ...initial.map((image) => image.number)))
  const pendingCaretRef = useRef<number | null>(null)
  const generationRef = useRef(0)

  const updateImages = (update: (current: PromptImagePreview[]) => PromptImagePreview[]): void => {
    const nextImages = update(imagesRef.current)
    imagesRef.current = nextImages
    setImages(nextImages)
  }

  useEffect(() => {
    if (!loadPreview) return
    for (const image of initial) {
      // Without a preview it stays attached and can still be removed.
      void loadPreview(image.number).then((preview) => {
        updateImages((current) => current.map((entry) => (
          entry.id === image.id ? { ...entry, preview } : entry
        )))
      }).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    // Keep the caret after the image references inserted by a paste.
    const caret = pendingCaretRef.current
    if (caret === null) return
    pendingCaretRef.current = null
    textareaRef.current?.setSelectionRange?.(caret, caret)
  }, [text])

  /** Drops what is still being saved. */
  const discardPending = useCallback((): void => {
    generationRef.current += 1
  }, [])

  /** Starts over without images; `caret` is placed once the text changes. */
  const reset = useCallback((caret: number | null): void => {
    generationRef.current += 1
    numberRef.current = 0
    imagesRef.current = []
    setImages([])
    pendingCaretRef.current = caret
  }, [])

  const remove = (previewId: number): void => {
    const image = imagesRef.current.find((entry) => entry.id === previewId)
    if (!image) return
    updateImages((current) => current.filter((entry) => entry.id !== previewId))
    setText((current) => removePromptImageReference(current, image.number))
  }

  const attach = async (
    image: ClipboardPromptImage,
    previewId: number,
    generation: number,
  ): Promise<void> => {
    try {
      const [preview, buffer] = await Promise.all([
        readImageDataUrl(image.file),
        image.file.arrayBuffer(),
      ])
      if (
        generation !== generationRef.current
        || !imagesRef.current.some((entry) => entry.id === previewId)
      ) return

      updateImages((current) => current.map((entry) => (
        entry.id === previewId ? { ...entry, preview } : entry
      )))
      const savedImage = await window.electron.agents.savePromptImage({
        mimeType: image.mimeType,
        data: new Uint8Array(buffer),
      })
      if (generation !== generationRef.current) return

      updateImages((current) => current.map((entry) => (
        entry.id === previewId ? { ...entry, path: savedImage.path } : entry
      )))
    } catch {
      if (
        generation !== generationRef.current
        || !imagesRef.current.some((entry) => entry.id === previewId)
      ) return
      remove(previewId)
      setError(t('agentsView.promptImageAttachError'))
    }
  }

  const paste = (event: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const clipboardImages = getClipboardPromptImages(event.clipboardData)
    if (clipboardImages.length === 0) return

    event.preventDefault()
    setError(null)

    const currentImages = imagesRef.current
    const acceptedImages: ClipboardPromptImage[] = []
    let hasOversizedImage = false
    let hasTooManyImages = false
    for (const image of clipboardImages) {
      if (image.file.size > MAX_PROMPT_IMAGE_SIZE) {
        hasOversizedImage = true
        continue
      }
      if (currentImages.length + acceptedImages.length >= MAX_PROMPT_IMAGE_COUNT) {
        hasTooManyImages = true
        continue
      }
      acceptedImages.push(image)
    }

    if (hasOversizedImage) setError(t('agentsView.promptImageTooLarge'))
    else if (hasTooManyImages) setError(t('agentsView.promptImageLimit'))

    if (acceptedImages.length === 0) return

    const textarea = event.currentTarget
    const lastNumber = skipCitedNumbers
      ? Math.max(numberRef.current, ...citedImageNumbers(textarea.value))
      : numberRef.current
    const numbers = acceptedImages.map((_image, index) => lastNumber + index + 1)
    const edit = insertPromptImageReferences(
      textarea.value,
      textarea.selectionStart ?? textarea.value.length,
      textarea.selectionEnd ?? textarea.value.length,
      numbers,
    )
    if (maxTextLength !== undefined && edit.value.length > maxTextLength) {
      setError(t('agentsView.promptImageAttachError'))
      return
    }

    numberRef.current = lastNumber + numbers.length
    const newPreviews = numbers.map((number) => ({ id: ++idRef.current, number, preview: '', path: null }))
    updateImages((current) => [...current, ...newPreviews])
    pendingCaretRef.current = edit.caret
    setText(edit.value)
    const generation = generationRef.current
    acceptedImages.forEach((image, index) => {
      void attach(image, newPreviews[index].id, generation)
    })
  }

  return {
    images,
    isSaving: images.some((image) => image.path === null),
    paste,
    remove,
    reset,
    discardPending,
  }
}
