import React, { useCallback, useEffect, useState } from 'react'
import type { BotCallConfirmRequest } from '@shared/bots'
import { BotCallConfirmDialog } from './BotCallConfirmDialog'

/** Keep it mounted: a request sent while it is not listening is lost. */
export function BotCallConfirmHost(): React.ReactElement {
  // Bot calls wait here until the user answers, one dialog at a time.
  const [botCallConfirmQueue, setBotCallConfirmQueue] = useState<BotCallConfirmRequest[]>([])
  useEffect(() => {
    if (!window.electron.bots?.onCallConfirmRequest) return
    return window.electron.bots.onCallConfirmRequest((request) => {
      setBotCallConfirmQueue((queue) => [...queue, request])
    })
  }, [])
  const respondToBotCall = useCallback((allowed: boolean) => {
    const current = botCallConfirmQueue[0]
    if (!current) return
    void window.electron.bots.respondCallConfirm(current.requestId, allowed)
    setBotCallConfirmQueue((queue) => queue.filter((request) => request.requestId !== current.requestId))
  }, [botCallConfirmQueue])

  return <BotCallConfirmDialog request={botCallConfirmQueue[0] ?? null} onRespond={respondToBotCall} />
}
