import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'

export interface TileCreationPickers {
  showProfilePicker: boolean
  showNotePicker: boolean
  setShowProfilePicker: Dispatch<SetStateAction<boolean>>
  setShowNotePicker: Dispatch<SetStateAction<boolean>>
  /** Closes the profile picker only, which is all that Escape does. */
  closeProfilePicker: () => void
  /** Element that holds the pickers; a press outside it closes them. */
  footerRef: RefObject<HTMLDivElement | null>
}

/** Which tile creation picker of the sidebar footer is open. */
export function useTileCreationPickers(): TileCreationPickers {
  const [showProfilePicker, setShowProfilePicker] = useState(false)
  const [showNotePicker, setShowNotePicker] = useState(false)
  const footerRef = useRef<HTMLDivElement | null>(null)
  const closeProfilePicker = useCallback(() => setShowProfilePicker(false), [])

  useEffect(() => {
    if (!showProfilePicker && !showNotePicker) return

    const handlePointerDown = (event: MouseEvent) => {
      if (!footerRef.current?.contains(event.target as Node)) {
        setShowProfilePicker(false)
        setShowNotePicker(false)
      }
    }

    window.addEventListener('mousedown', handlePointerDown)
    return () => window.removeEventListener('mousedown', handlePointerDown)
  }, [showNotePicker, showProfilePicker])

  return {
    showProfilePicker,
    showNotePicker,
    setShowProfilePicker,
    setShowNotePicker,
    closeProfilePicker,
    footerRef,
  }
}
