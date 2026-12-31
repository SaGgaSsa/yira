import React, { useCallback, useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentActiveSession, AgentProvider, WorkSettings } from '@shared/types'
import { WORK_LIMITS, WORK_STAGES, type WorkNotDone, type WorkStage } from '@shared/work'
import type { WorkApi } from '@shared/workApi'
import { useWork } from '@/hooks/useWork'
import { filterEntries, isWorkActive, worksInWorkspace } from '@/utils/workView'
import { BackButton, workButtonClass, workSelectClass, type WorkViewContext } from './shared'
import { WorkCreateForm } from './WorkCreateForm'
import { WorkDecisions } from './WorkDecisions'
import { WorkDesignReview } from './WorkDesignReview'
import { WorkDetail } from './WorkDetail'
import { WorkList } from './WorkList'

export interface WorkScreenProps {
  /** Must keep its identity between renders. */
  api: WorkApi
  workspaces: readonly { id: string; name: string }[]
  sessions: readonly AgentActiveSession[]
  providers: readonly AgentProvider[]
  /** Choices preselected in the forms. */
  defaults: Omit<WorkSettings, 'enabled'>
  onOpenSession: (workspaceId: string, tileId: string) => void
  initialWorkId?: string
}

type WorkRoute = { name: 'list' } | { name: 'decisions' } | { name: 'new'; from?: WorkNotDone } | { name: 'work'; workId: string }

export function WorkScreen({
  api,
  workspaces,
  sessions,
  providers,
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

  useEffect(() => {
    if (initialWorkId) setRoute({ name: 'work', workId: initialWorkId })
  }, [initialWorkId])

  const openWork = useCallback((id: string) => setRoute({ name: 'work', workId: id }), [])
  const openList = useCallback(() => setRoute({ name: 'list' }), [])

  const context: WorkViewContext = {
    now,
    api,
    snapshot,
    workspaces,
    workspaceName: (id) => workspaces.find((workspace) => workspace.id === id)?.name || id,
    sessions,
    providers,
    defaults,
    run,
    onOpenSession,
    openWork,
    openList,
    createWorkFrom: (from) => setRoute({ name: 'new', from }),
  }

  const tab = route.name === 'list' || route.name === 'decisions' ? route.name : null
  const activeCount = worksInWorkspace(snapshot.works, workspaceId).filter(isWorkActive).length
  const entryCount = filterEntries(
    snapshot,
    [...snapshot.decisions.filter((decision) => decision.state !== 'replaced'), ...snapshot.notDone],
    { workspaceId, workId: '', stage: '' },
  ).length
  const work = route.name === 'work' ? snapshot.works.find((candidate) => candidate.id === route.workId) : undefined

  const renderPage = () => {
    if (loading) return <p role="status" className="p-6 text-sm text-text-secondary">{t('work.loading')}</p>
    if (route.name === 'new') {
      const { from } = route
      const initial = from && {
        title: from.what.slice(0, WORK_LIMITS.title),
        objective: `${from.what}\n\n${from.reason}`,
        workspaceIds: snapshot.works.find((candidate) => candidate.id === from.workId)?.workspaceIds ?? [],
      }
      return <WorkCreateForm key={from?.id ?? 'new'} context={context} initial={initial} />
    }
    if (route.name === 'work') {
      // A work just created is not in the snapshot until the next reload.
      if (!work) return <div className="p-6"><BackButton onClick={openList} /></div>
      if (work.phase === 'define') return <WorkCreateForm key={work.id} context={context} work={work} />
      if (work.phase === 'design') return <WorkDesignReview key={work.id} context={context} work={work} />
      return <WorkDetail key={work.id} context={context} work={work} />
    }
    if (snapshot.works.length === 0) {
      return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="max-w-md text-sm text-text-secondary">{t('work.emptyBody')}</p>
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
        <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-6 pt-3">
          <h1 className="pb-3 text-xl font-semibold text-text-display">{t('work.title')}</h1>
          <nav aria-label={t('work.viewsLabel')} className="flex flex-1 gap-5 self-end">
            {([['list', 'work.tabWorks', activeCount], ['decisions', 'work.tabDecisions', entryCount]] as const).map(
              ([name, label, count]) => (
                <button
                  key={name}
                  type="button"
                  aria-current={tab === name ? 'page' : undefined}
                  className={`flex items-baseline gap-2 whitespace-nowrap border-b-2 pb-3 text-sm focus-visible:outline-2 focus-visible:outline-accent ${
                    tab === name ? 'border-text-display text-text-display' : 'border-transparent text-text-secondary'
                  }`}
                  onClick={() => setRoute(name === 'list' ? { name: 'list' } : { name: 'decisions' })}
                >
                  {t(label)}
                  <span className="font-mono text-xs">{count}</span>
                </button>
              ),
            )}
          </nav>
          <div className="flex flex-wrap items-center gap-2 pb-3">
            {tab === 'decisions' && (
              <>
                <select aria-label={t('work.workFilter')} className={workSelectClass} value={workId} onChange={(event) => setWorkId(event.target.value)}>
                  <option value="">{t('work.allWorks')}</option>
                  {snapshot.works.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
                <select aria-label={t('work.stageFilter')} className={workSelectClass} value={stage} onChange={(event) => setStage(event.target.value as WorkStage | '')}>
                  <option value="">{t('work.allStages')}</option>
                  {WORK_STAGES.map((item) => <option key={item} value={item}>{t(`work.stages.${item}`)}</option>)}
                </select>
              </>
            )}
            <select aria-label={t('work.workspaceFilter')} className={workSelectClass} value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
              <option value="">{t('work.allWorkspaces')}</option>
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
            <button type="button" className={workButtonClass.primary} onClick={() => setRoute({ name: 'new' })}>
              <Plus size={14} aria-hidden="true" />
              {t('work.newWork')}
            </button>
          </div>
        </header>
      )}
      {error && (
        <div role="alert" className="flex shrink-0 items-start gap-3 border-b border-danger/40 bg-danger/10 px-6 py-2 text-sm text-danger">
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
