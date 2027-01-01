import React from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentProvider } from '@shared/types'
import { isBotAvailableInWorkspace, type BotDefinition } from '@shared/bots'
import { WORK_BOT_STAGES, type WorkBotStage, type WorkStageBots as StageBots } from '@shared/workBots'
import { SelectMenu } from '../SelectMenu'
import { botOption, workButtonClass } from './shared'

interface StageBotProps {
  stage: WorkBotStage
  value: StageBots
  onChange: (value: StageBots) => void
  bots: readonly BotDefinition[]
  providers: readonly AgentProvider[]
}

type Workspaces = readonly { id: string; name: string }[]

/** Replaces one stage; a stage that says nothing is left out. */
function withStage(
  value: StageBots,
  stage: WorkBotStage,
  botId: string | undefined,
  workspaces: Record<string, string | null>,
): StageBots {
  const next = { ...value }
  const hasWorkspaces = Object.keys(workspaces).length > 0
  if (botId === undefined && !hasWorkspaces) delete next[stage]
  else next[stage] = { ...(botId === undefined ? {} : { botId }), ...(hasWorkspaces ? { workspaces } : {}) }
  return next
}

/** The bot of one stage, for every workspace without its own. */
export function StageBotSelect({ stage, value, onChange, bots, providers }: StageBotProps): React.ReactElement {
  const { t } = useTranslation()
  const usable = bots.filter((bot) => providers.includes(bot.provider))
  return (
    <SelectMenu
      ariaLabel={t(`work.stages.${stage}`)}
      placeholder={t('work.bots.unavailable')}
      className="max-w-60"
      value={value[stage]?.botId ?? ''}
      options={[{ value: '', label: t('work.bots.none') }, ...usable.map(botOption)]}
      onChange={(botId) => onChange(withStage(value, stage, botId || undefined, value[stage]?.workspaces ?? {}))}
    />
  )
}

/** Workspaces with another choice for a stage. The design covers every workspace and has none. */
export function StageBotExceptions({ stage, value, onChange, bots, providers, workspaces }: StageBotProps & {
  workspaces: Workspaces
}): React.ReactElement | null {
  const { t } = useTranslation()
  if (stage === 'design' || workspaces.length === 0) return null

  const overrides = value[stage]?.workspaces ?? {}
  const usable = bots.filter((bot) => providers.includes(bot.provider))
  const others = workspaces.filter(({ id }) => !Object.hasOwn(overrides, id))
  const change = (next: Record<string, string | null>) => onChange(withStage(value, stage, value[stage]?.botId, next))

  return (
    <div className="flex min-w-0 max-w-full flex-col items-start gap-2">
      {workspaces.filter(({ id }) => Object.hasOwn(overrides, id)).map(({ id, name }) => {
        const names = { stage: t(`work.stages.${stage}`), workspace: name }
        const remove = t('work.bots.removeException', names)
        return (
          <div key={id} className="flex min-w-0 max-w-full flex-col items-start gap-1">
            <span className="max-w-full truncate text-sm text-text-secondary" title={name}>{name}</span>
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <SelectMenu
                ariaLabel={t('work.bots.inWorkspace', names)}
                placeholder={t('work.bots.unavailable')}
                className="max-w-60"
                value={overrides[id] ?? ''}
                options={[
                  { value: '', label: t('work.bots.none') },
                  ...usable.filter((bot) => isBotAvailableInWorkspace(bot, id)).map(botOption),
                ]}
                onChange={(botId) => change({ ...overrides, [id]: botId || null })}
              />
              <button
                type="button"
                className={workButtonClass.icon}
                aria-label={remove}
                title={remove}
                onClick={() => change(Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== id)))}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        )
      })}
      {/* With one workspace, the bot of the stage is already its own. */}
      {others.length > 0 && workspaces.length > 1 && (
        <SelectMenu
          ariaLabel={t(`work.stages.${stage}`)}
          placeholder={t('work.bots.another')}
          className="max-w-full"
          value=""
          options={others.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(id) => change({ ...overrides, [id]: null })}
        />
      )}
    </div>
  )
}

/** Who does each stage, one under another. */
export function WorkStageBots({ stages = WORK_BOT_STAGES, ...props }: Omit<StageBotProps, 'stage'> & {
  workspaces: Workspaces
  stages?: readonly WorkBotStage[]
}): React.ReactElement {
  const { t } = useTranslation()
  return (
    <ul className="flex w-full min-w-0 flex-col gap-3">
      {stages.map((stage) => (
        <li key={stage} className="flex flex-col items-start gap-2">
          <span className="text-sm text-text-secondary">{t(`work.stages.${stage}`)}</span>
          <StageBotSelect {...props} stage={stage} />
          <StageBotExceptions {...props} stage={stage} />
        </li>
      ))}
    </ul>
  )
}
