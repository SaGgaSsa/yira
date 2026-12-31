import { useLayoutEffect } from 'react'
import { requestConfirm } from '@/components/AppDialogHost'
import { i18n } from '@/i18n'

// Forms with their own Save button that hold changes not saved yet.
const holders = new Set<symbol>()

/** Marks the form as holding unsaved changes while `dirty`, so leaving it asks first. */
export function useUnsavedChanges(dirty: boolean): void {
  useLayoutEffect(() => {
    if (!dirty) return
    const holder = Symbol('unsaved')
    holders.add(holder)
    return () => {
      holders.delete(holder)
    }
  }, [dirty])
}

export function hasUnsavedChanges(): boolean {
  return holders.size > 0
}

/**
 * Runs `leave`, which must take the form off the screen. With unsaved changes it asks first,
 * and runs `stay` instead when the user keeps editing.
 */
export function leaveUnsavedChanges(leave: () => void, stay?: () => void): void {
  if (!hasUnsavedChanges()) {
    leave()
    return
  }
  void requestConfirm({
    title: i18n.t('bots.leaveTitle'),
    message: i18n.t('bots.leaveMessage'),
    confirmLabel: i18n.t('bots.discard'),
    cancelLabel: i18n.t('bots.keepEditing'),
    warning: i18n.t('bots.leaveWarning'),
    danger: true,
  }).then((discard) => {
    if (!discard) {
      stay?.()
      return
    }
    // `leave` may go through another guarded step, which must not ask again.
    holders.clear()
    leave()
  })
}
