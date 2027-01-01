import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkApi } from '@shared/workApi'
import { useSettingsStore } from '@/store/settingsStore'
import { workSessionPlaces } from '@/utils/workView'
import { useWork } from './useWork'

export interface WorkSessionLabel {
  /** Such as `Test 2`; the first round has no number. */
  short: string
  /** Such as `Test, round 2`. */
  full: string
}

/** Labels of the sessions opened from Work, by tile. Empty while Work is off. */
export function useWorkSessionLabels(api: WorkApi): ReadonlyMap<string, WorkSessionLabel> {
  const { t } = useTranslation()
  const enabled = useSettingsStore((state) => state.work.enabled)
  const environments = useSettingsStore((state) => state.environments)
  const { snapshot } = useWork(enabled ? api : null)

  return useMemo(() => {
    const labels = new Map<string, WorkSessionLabel>()
    if (!enabled) return labels
    for (const [tileId, { stage, round, environmentId }] of workSessionPlaces(snapshot)) {
      const name = t(`work.stages.${stage}`)
      const environment = environments.find(({ id }) => id === environmentId)?.name
      const suffix = environment ? ` · ${environment}` : ''
      labels.set(tileId, {
        short: (round > 1 ? `${name} ${round}` : name) + suffix,
        full: (round > 1 ? `${name}, ${t('work.status.round', { number: round })}` : name) + suffix,
      })
    }
    return labels
  }, [enabled, environments, snapshot, t])
}
