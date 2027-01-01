import React, { useCallback, useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentActiveSession, AgentProvider, WorkSettings } from '@shared/types'
import type { BotDefinition } from '@shared/bots'
import { WORK_STAGES, type WorkStage } from '@shared/work'
import type { WorkApi } from '@shared/workApi'
import { useWork } from '@/hooks/useWork'
import { useSettingsStore } from '@/store/settingsStore'
import { filterEntries, isWorkActive, worksInWorkspace } from '@/utils/workView'
import { SelectMenu } from '../SelectMenu'
import { BackButton, workButtonClass, type NewWorkDraft, type WorkFocus, type WorkViewContext } from './shared'
import { WorkCreateForm } from './WorkCreateForm'
import { WorkDecisions } from './WorkDecisions'
import { WorkDesignReview } from './WorkDesignReview'
import { WorkDetail } from './WorkDetail'
import { WorkFinish } from './WorkFinish'
import { WorkList } from './WorkList'

export interface WorkScreenProps {
  /** Must keep its identity between renders. */
  api: WorkApi
  workspaces: readonly { id: string; name: string }[]
  sessions: readonly AgentActiveSession[]
  providers: readonly AgentProvider[]
  bots?: readonly BotDefinition[]
  /** Choices preselected in the forms. */
  defaults: Omit<WorkSettings, 'enabled'>
  onOpenSession: (workspaceId: string, tileId: string) => void
  initialWorkId?: string
}

type WorkRoute =
  | { name: 'list' }
  | { name: 'decisions' }
  | { name: 'new'; draft?: NewWorkDraft }
  | { name: 'work'; workId: string; focus?: WorkFocus }
  | { name: 'finish'; workId: string }

const NO_BOTS: readonly BotDefinition[] = []

export function WorkScreen({
  api,
  workspaces,
  sessions,
  providers,
  bots = NO_BOTS,
  defaults,
  onOpenSession,
  initialWorkId,
}: WorkScreenProps): React.ReactElement {
  const { t } = useTranslation()
  const { snapshot, now, loading, error, run, dismissError } = useWork(api)
  const [route, setRoute] = useState<WorkRoute>(
    () => initialWorkId ? { name: 'work', workId: initialWorkId } : { name: 'list' },
  )
  const [workspaceId, setWorkspaceId] = useState('')
  const [workId, setWorkId] = useState('')
  const [stage, setStage] = useState<WorkStage | ''>('')
  const environments = useSettingsStore((state) => state.environments)
  const dbxEnabled = useSettingsStore((state) => state.dbx.enabled)

  useEffect(() => {
    if (initialWorkId) setRoute({ name: 'work', workId: initialWorkId })
  }, [initialWorkId])

  const openWork = useCallback((id: string, focus?: WorkFocus) => setRoute({ name: 'work', workId: id, focus }), [])
  const openList = useCallback(() => setRoute({ name: 'list' }), [])

  const context: WorkViewContext = {
    now,
    api,
    snapshot,
    workspaces,
    workspaceName: (id) => workspaces.find((workspace) => workspace.id === id)?.name || id,
    sessions,
    providers,
    bots,
    environments,
    dbxEnabled,
    defaults,
    run,
    onOpenSession,
    openWork,
    openList,
    createWorkFrom: (draft) => setRoute({ name: 'new', draft }),
    finishWork: (id) => setRoute({ name: 'finish', workId: id }),
  }

  const tab = route.name === 'list' || route.name === 'decisions' ? route.name : null
  const activeCount = worksInWorkspace(snapshot.works, workspaceId).filter(isWorkActive).length
  const reviewCount = filterEntries(
    snapshot,
    snapshot.decisions.filter((decision) => decision.state === 'to-review'),
    { workspaceId, workId: '', stage: '' },
  ).length
  const work = route.name === 'work' || route.name === 'finish' ? snapshot.works.find((candidate) => candidate.id === route.workId) : undefined

  const renderPage = () => {
    if (loading) return <p role="status" className="p-6 text-base text-text-secondary">{t('work.loading')}</p>
    if (route.name === 'new') return <WorkCreateForm key="new" context={context} initial={route.draft} />
    if (route.name === 'work' || route.name === 'finish') {
      // A work just created is not in the snapshot until the next reload.
      if (!work) return <div className="p-6"><BackButton onClick={openList} /></div>
      if (work.phase === 'define') return <WorkCreateForm key={work.id} context={context} work={work} />
      if (work.phase === 'design') return <WorkDesignReview key={work.id} context={context} work={work} />
      if (route.name === 'finish' && work.phase === 'tasks') return <WorkFinish key={work.id} context={context} work={work} />
      return <WorkDetail key={work.id} context={context} work={work} focus={route.name === 'work' ? route.focus : undefined} />
    }
    if (snapshot.works.length === 0) {
      return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="max-w-md text-base text-text-secondary">{t('work.emptyBody')}</p>
          <button type="button" className={workButtonClass.primary} onClick={() => setRoute({ name: 'new' })}>
            {t('work.newWork')}
          </button>
        </div>
      )
    }
    if (route.name === 'decisions') return <WorkDecisions context={context} filters={{ workspaceId, workId, stage }} />
    return <WorkList context={context} workspaceId={workspaceId} />
  }

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg-primary" data-work-view="true">
      {tab && (
        <header className="flex shrink-0 flex-wrap items-stretch gap-x-6 border-b border-border px-6">
          <h1 className="flex min-h-12 items-center text-xl font-semibold text-text-display">{t('work.title')}</h1>
          <nav aria-label={t('work.viewsLabel')} className="flex min-h-12 flex-1 gap-5">
            {([['list', 'work.tabWorks', activeCount], ['decisions', 'work.tabDecisions', reviewCount]] as const).map(
              ([name, label, count]) => (
                <button
                  key={name}
                  type="button"
                  aria-current={tab === name ? 'page' : undefined}
                  className={`flex items-center gap-2 whitespace-nowrap border-y-2 border-t-transparent text-sm focus-visible:outline-2 focus-visible:outline-accent ${
                    tab === name ? 'border-b-text-display text-text-display' : 'border-b-transparent text-text-secondary'
                  }`}
                  onClick={() => setRoute(name === 'list' ? { name: 'list' } : { name: 'decisions' })}
                >
                  {t(label)}
                  <span className={`tabular-nums text-xs ${name === 'decisions' && count > 0 ? 'text-warning' : ''}`}>{count}</span>
                </button>
              ),
            )}
          </nav>
          <div className="flex flex-wrap items-center gap-2 py-3">
            {tab === 'decisions' && (
              <>
                <SelectMenu
                  ariaLabel={t('work.workFilter')}
                  className="max-w-60"
                  value={workId}
                  options={[{ value: '', label: t('work.allWorks') }, ...snapshot.works.map((item) => ({ value: item.id, label: item.title }))]}
                  onChange={setWorkId}
                />
                <SelectMenu<WorkStage | ''>
                  ariaLabel={t('work.stageFilter')}
                  value={stage}
                  options={[{ value: '', label: t('work.allStages') }, ...WORK_STAGES.map((item) => ({ value: item, label: t(`work.stages.${item}`) }))]}
                  onChange={setStage}
                />
              </>
            )}
            <SelectMenu
              ariaLabel={t('work.workspaceFilter')}
              className="max-w-60"
              value={workspaceId}
              options={[{ value: '', label: t('work.allWorkspaces') }, ...workspaces.map(({ id, name }) => ({ value: id, label: name }))]}
              onChange={setWorkspaceId}
            />
            <button type="button" className={workButtonClass.primary} onClick={() => setRoute({ name: 'new' })}>
              <Plus size={14} aria-hidden="true" />
              {t('work.newWork')}
            </button>
          </div>
        </header>
      )}
      {error && (
        <div role="alert" className="flex shrink-0 items-start gap-3 border-b border-danger/40 bg-danger/10 px-6 py-2 text-base text-danger">
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button type="button" aria-label={t('work.dismissError')} title={t('work.dismissError')} className="focus-visible:outline-2 focus-visible:outline-accent" onClick={dismissError}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {renderPage()}
    </div>
  )
}
