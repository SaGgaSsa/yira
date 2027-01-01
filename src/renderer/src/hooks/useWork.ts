import { useCallback, useEffect, useState } from 'react'
import { EMPTY_WORK_SNAPSHOT, type WorkSnapshot } from '@shared/work'
import type { WorkApi } from '@shared/workApi'
import { errorText, MESSAGE_GRACE_MS } from '@/utils/workView'

export interface UseWork {
  snapshot: WorkSnapshot
  /** Time of the last load, refreshed once a pending message should have arrived. */
  now: number
  loading: boolean
  error: string | null
  /** Runs an action, keeps its error to show it and reports whether it worked. */
  run: (action: () => Promise<unknown>) => Promise<boolean>
  dismissError: () => void
}

/** `api` must keep its identity between renders. Without it nothing is loaded. */
export function useWork(api: WorkApi | null): UseWork {
  const [snapshot, setSnapshot] = useState<WorkSnapshot>(EMPTY_WORK_SNAPSHOT)
  const [now, setNow] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!api) return
    let active = true
    let latest = 0
    const load = async () => {
      // Only the answer of the last request counts.
      const request = ++latest
      try {
        const next = await api.snapshot()
        if (!active || request !== latest) return
        setSnapshot(next)
        setNow(Date.now())
        setLoading(false)
      } catch (failure) {
        if (!active || request !== latest) return
        setError(errorText(failure))
        setLoading(false)
      }
    }
    const unsubscribe = api.onChanged(() => { void load() })
    void load()
    return () => {
      active = false
      unsubscribe()
    }
  }, [api])

  const hasPendingMessages = snapshot.messages.some((message) => !message.deliveredAt)
  useEffect(() => {
    if (!hasPendingMessages) return
    const timer = setTimeout(() => setNow(Date.now()), MESSAGE_GRACE_MS + 100)
    return () => clearTimeout(timer)
  }, [hasPendingMessages, snapshot])

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError(null)
    try {
      await action()
      return true
    } catch (failure) {
      setError(errorText(failure))
      return false
    }
  }, [])

  const dismissError = useCallback(() => setError(null), [])

  return { snapshot, now, loading, error, run, dismissError }
}
