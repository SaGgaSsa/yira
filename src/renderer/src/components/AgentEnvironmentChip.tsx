import React, { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import type { TileState } from '@shared/types'
import { AgentEnvironmentPicker } from './AgentEnvironmentPicker'
import { AgentSessionTileContext } from './AgentSessionTileContext'

// The header behind the chip drags and focuses the tile, also for events of the portaled menu.
const stopPropagation = (event: React.SyntheticEvent): void => event.stopPropagation()

/** Environments of an agent tile in its header; nothing for other tiles. */
export function AgentEnvironmentChip({ tile, className = '' }: {
  tile: TileState
  className?: string
}): React.ReactElement | null {
  const { t } = useTranslation()
  const environments = useContext(AgentSessionTileContext)?.environments
  const state = environments?.getState(tile)
  if (!environments || !state) return null

  const names = state.selected.map((environment) => environment.name ?? t('environments.removed')).join(', ')

  return (
    <div
      className={`flex min-w-0 ${names ? '' : 'shrink-0'} ${className}`}
      onMouseDown={stopPropagation}
      onClick={stopPropagation}
      onDoubleClick={stopPropagation}
      onContextMenu={stopPropagation}
    >
      <AgentEnvironmentPicker
        compact={{ text: names }}
        environments={state.offered}
        selectedIds={state.selected.map((environment) => environment.id)}
        disabled={state.applying}
        lockedTitle={state.fromWork ? t('environments.fromWork') : undefined}
        confirm={{
          hint: t(state.resumes ? 'environments.restartHint' : 'environments.restartHintNew'),
          action: t('environments.restart'),
          onConfirm: (environmentIds) => { void environments.apply(tile, environmentIds) },
        }}
      />
    </div>
  )
}
