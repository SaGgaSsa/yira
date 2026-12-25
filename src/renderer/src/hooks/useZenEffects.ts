import { useEffect } from 'react'
import { getZenRemainingMs, useZenStore } from '../store/zenStore'
import { playAgentAlertSound } from '../utils/agentAlertSound'

/** Window and timer side effects of zen mode. */
export function useZenEffects(): void {
  const zenSummary = useZenStore((state) => state.summary)
  const zenFullScreen = useZenStore((state) => state.fullScreen)
  const zenSessionRunning = useZenStore((state) => state.session?.status === 'running')
  const zenSessionEndsAt = useZenStore((state) => state.session?.endsAt ?? null)

  useEffect(() => {
    return useZenStore.subscribe((state, previousState) => {
      if (state.fullScreen === previousState.fullScreen) return
      void window.electron.window.setFullScreen(state.fullScreen).catch((error: unknown) => {
        console.error('[App] Failed to change full screen for zen mode:', error)
      })
    })
  }, [])

  useEffect(() => {
    if (!zenFullScreen) return

    let lastEscapeAt = 0
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return

      const now = Date.now()
      if (now - lastEscapeAt <= 500) {
        event.preventDefault()
        event.stopPropagation()
        useZenStore.getState().setFullScreen(false)
        lastEscapeAt = 0
        return
      }

      lastEscapeAt = now
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [zenFullScreen])

  useEffect(() => {
    if (!zenSessionRunning) return

    const finishIfElapsed = () => {
      const session = useZenStore.getState().session
      if (!session || session.status !== 'running') return
      if (getZenRemainingMs(session, Date.now()) === 0) useZenStore.getState().finish('completed')
    }

    finishIfElapsed()
    const interval = window.setInterval(finishIfElapsed, 1000)
    return () => window.clearInterval(interval)
  }, [zenSessionEndsAt, zenSessionRunning])

  useEffect(() => {
    if (zenSummary?.reason !== 'completed') return

    playAgentAlertSound('completed')
    void window.electron.notifications.requestAttention().catch((error: unknown) => {
      console.error('[App] Failed to request attention for zen summary:', error)
    })
  }, [zenSummary])
}
