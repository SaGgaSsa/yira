import React, { useCallback } from 'react'
import { create } from 'zustand'
import { AppDialog, type ConfirmDialogOptions, type PromptDialogOptions } from './AppDialog'

type PromptDialogState = {
  request: { mode: 'prompt' } & PromptDialogOptions
  resolve: (value: string | null) => void
}

type ConfirmDialogState = {
  request: { mode: 'confirm' } & ConfirmDialogOptions
  resolve: (value: boolean) => void
}

type ActiveDialogState = PromptDialogState | ConfirmDialogState | null

// One dialog at a time: a new request replaces the open one, whose promise then never settles.
const useAppDialogStore = create<{ dialog: ActiveDialogState }>(() => ({ dialog: null }))

export function requestPrompt(request: PromptDialogOptions): Promise<string | null> {
  return new Promise((resolve) => {
    useAppDialogStore.setState({
      dialog: {
        request: {
          mode: 'prompt',
          ...request,
        },
        resolve,
      },
    })
  })
}

export function requestConfirm(request: ConfirmDialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useAppDialogStore.setState({
      dialog: {
        request: {
          mode: 'confirm',
          ...request,
        },
        resolve,
      },
    })
  })
}

function isPromptDialog(dialog: PromptDialogState | ConfirmDialogState): dialog is PromptDialogState {
  return dialog.request.mode === 'prompt'
}

function cancelDialog(dialog: ActiveDialogState): void {
  if (!dialog) return

  if (isPromptDialog(dialog)) {
    dialog.resolve(null)
  } else {
    dialog.resolve(false)
  }

  useAppDialogStore.setState({ dialog: null })
}

/** Cancels the open dialog. Returns true when there was one. */
export function cancelAppDialog(): boolean {
  const { dialog } = useAppDialogStore.getState()
  cancelDialog(dialog)
  return dialog !== null
}

export function AppDialogHost(): React.ReactElement {
  const dialog = useAppDialogStore((state) => state.dialog)

  // Both handlers act on the rendered dialog, not on whatever is stored when they run.
  const cancel = useCallback(() => cancelDialog(dialog), [dialog])

  const confirm = useCallback((value?: string) => {
    if (!dialog) return

    if (isPromptDialog(dialog)) {
      dialog.resolve(value ?? null)
    } else {
      dialog.resolve(true)
    }

    useAppDialogStore.setState({ dialog: null })
  }, [dialog])

  return (
    <AppDialog
      request={dialog?.request ?? null}
      onCancel={cancel}
      onConfirm={confirm}
    />
  )
}
