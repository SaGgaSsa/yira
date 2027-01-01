import React, { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Work, WorkTask } from '@shared/work'
import {
  FINAL_ID,
  GRAPH,
  buildWorkGraph,
  edgePath,
  type GraphBox,
  type GraphEdge,
  type GraphNode,
} from '@/utils/workGraph'
import { chainOf } from '@/utils/workGraphAnalysis'
import { taskRound, taskStatus, type WorkTaskStatus, type WorkTone } from '@/utils/workView'
import { workToneClass, type WorkViewContext } from './shared'
import { WorkProgressPanel } from './WorkProgressPanel'

const BORDER: Record<WorkTone, string> = {
  accent: 'border-accent/60',
  warning: 'border-warning/60',
  success: 'border-success/60',
  danger: 'border-danger/60',
  muted: 'border-border-visible',
}

const SEGMENT: Record<WorkTone, string> = {
  accent: 'bg-accent',
  warning: 'bg-warning',
  success: 'bg-success',
  danger: 'bg-danger',
  muted: 'bg-text-secondary',
}

const place = ({ x, y, width, height }: GraphBox): React.CSSProperties => ({ left: x, top: y, width, height })

/** One segment per stage the task goes through. */
function Segments({ work, task, status }: { work: Work; task: WorkTask; status: WorkTaskStatus }): React.ReactElement {
  const stages = work.flow === 'short' ? ['implement', 'test'] : ['implement', 'test', 'review']
  const current = stages.indexOf(task.stage)
  const started = task.stage !== 'implement' || (status.key !== 'ready' && status.key !== 'waitingTasks')

  return (
    <span aria-hidden="true" className="flex gap-[3px]">
      {stages.map((stage, index) => {
        const color = task.stage === 'done'
          ? 'bg-success'
          : index < current
            ? 'bg-text-primary'
            : index === current && started ? SEGMENT[status.tone] : 'bg-border-visible'
        return <span key={stage} data-segment={color} className={`h-1 w-4 rounded-full ${color}`} />
      })}
    </span>
  )
}

function TaskNode({ context, work, node, selected, dimmed, onSelect }: {
  context: WorkViewContext
  work: Work
  node: GraphNode
  selected: boolean
  dimmed: boolean
  onSelect: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const { task } = node
  const status = taskStatus(task, context.snapshot, context.sessions)
  const round = taskRound(task, task.stage)
  const statusText = t(`work.status.${status.key}`, { count: status.count, tasks: status.tasks })
    + (round > 1 ? `, ${t('work.status.round', { number: round })}` : '')
  const depends = node.dependsOn.length > 0 ? ` ${t('work.progress.dependsOn', { tasks: node.dependsOn.join(', ') })}` : ''

  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${t('work.progress.nodeLabel', { id: task.id, title: task.title, status: statusText })}${depends}`}
      data-work-node={task.id}
      className={`absolute flex flex-col gap-1 overflow-hidden rounded-lg bg-bg-tertiary px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent ${
        selected ? 'border-2 border-accent' : `border ${BORDER[status.tone]}`
      } ${dimmed ? 'opacity-40' : ''}`}
      style={place(node)}
      onClick={onSelect}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate tabular-nums text-xs text-text-secondary">{task.id}</span>
        <Segments work={work} task={task} status={status} />
      </span>
      <span className="line-clamp-2 break-words text-sm font-semibold leading-tight text-text-display">{task.title}</span>
      <span className={`mt-auto truncate text-xs ${workToneClass[status.tone]}`}>{statusText}</span>
    </button>
  )
}

function Edges({ edges, chain, width, height }: {
  edges: readonly GraphEdge[]
  chain: ReadonlySet<string> | null
  width: number
  height: number
}): React.ReactElement {
  const id = useId().replace(/[^A-Za-z0-9_-]/g, '')
  const isLit = (edge: GraphEdge) => !chain || (chain.has(edge.from) && chain.has(edge.to))
  const markers = [
    ['plain', 'var(--text-secondary)'],
    ['strong', 'var(--accent)'],
    ['question', 'var(--warning)'],
  ] as const

  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        {markers.map(([name, color]) => (
          <marker key={name} id={`${id}-${name}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0L8 4L0 8z" style={{ fill: color }} />
          </marker>
        ))}
      </defs>
      {/* Highlighted lines are drawn last so the faded ones never cover them. */}
      {[...edges].sort((left, right) => Number(isLit(left)) - Number(isLit(right))).map((edge) => {
        const lit = isLit(edge)
        const strong = chain !== null && lit && !edge.question
        const marker = edge.question ? 'question' : strong ? 'strong' : 'plain'
        return (
          <path
            key={`${edge.from}>${edge.to}`}
            data-work-edge={`${edge.from}>${edge.to}`}
            d={edgePath(edge.points)}
            fill="none"
            strokeWidth={strong ? 2 : 1.5}
            strokeDasharray={edge.question ? '4 4' : undefined}
            opacity={!lit ? 0.2 : edge.finished && !strong ? 0.4 : 1}
            markerEnd={`url(#${id}-${marker})`}
            style={{ stroke: edge.question ? 'var(--warning)' : strong ? 'var(--accent)' : 'var(--text-secondary)' }}
          />
        )
      })}
    </svg>
  )
}

function Legend({ short }: { short: boolean }): React.ReactElement {
  const { t } = useTranslation()
  const items = [
    ['w-5 border-t border-text-secondary', 'work.progress.legendTask'],
    ['w-5 border-t border-dashed border-warning', 'work.progress.legendQuestion'],
    ['h-1 w-5 rounded-full bg-text-primary', short ? 'work.progress.legendStagesShort' : 'work.progress.legendStages'],
  ] as const
  return (
    <ul className="flex shrink-0 flex-wrap gap-x-5 gap-y-1 px-6 py-2 text-sm text-text-secondary">
      {items.map(([sample, label]) => (
        <li key={label} className="flex items-center gap-2">
          <span aria-hidden="true" className={sample} />
          {t(label)}
        </li>
      ))}
    </ul>
  )
}

/** Tasks of a work as a graph, one lane per workspace and columns by dependency, over the detail of the selected one. */
export function WorkProgress({ context, work, header, initialTaskId }: {
  context: WorkViewContext
  work: Work
  header: React.ReactNode
  initialTaskId?: string
}): React.ReactElement {
  const { t } = useTranslation()
  const tasks = context.snapshot.tasks.filter((task) => task.workId === work.id)
  // With a single task there is nothing to choose from.
  const [selectedId, setSelectedId] = useState<string | null>(initialTaskId ?? (tasks.length === 1 ? tasks[0].id : null))
  const graph = buildWorkGraph(
    work.workspaceIds,
    tasks,
    work.phase === 'tasks'
      ? context.snapshot.questions.filter((question) => question.workId === work.id && question.answer === undefined)
      : [],
  )
  const selected = graph.nodes.find((node) => node.id === selectedId)
  const chain = selected ? chainOf(graph, selected.id) : null
  const dimmed = (id: string) => chain !== null && !chain.has(id)

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-work-progress="true"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !selected) return
        event.preventDefault()
        setSelectedId(null)
      }}
    >
      {header}
      <div className="flex min-h-0 flex-1 flex-col">
        {/* As tall as the graph, up to half of the page; the panel takes the rest. */}
        <div className="flex max-h-1/2 min-w-0 shrink-0 flex-col">
          <div role="group" aria-label={t('work.progress.graphLabel')} className="min-h-0 flex-1 overflow-auto px-6 py-3">
            <div className="relative" style={{ width: graph.width, height: graph.height }}>
              {graph.lanes.map((lane) => {
                const name = lane.workspaceId === null ? t('work.progress.you') : context.workspaceName(lane.workspaceId)
                return (
                  <div key={lane.workspaceId ?? ''} className="absolute rounded-xl bg-bg-secondary" style={place(lane)} data-work-lane={lane.workspaceId ?? ''}>
                    <span className="absolute top-2 max-w-[100px] truncate text-xs text-text-secondary" style={{ left: GRAPH.padLeft }} title={name}>
                      {name}
                    </span>
                  </div>
                )
              })}
              {graph.columns.map((column, index) => (
                <span key={index} className="nd-label absolute whitespace-nowrap text-text-secondary" style={{ left: column.x, top: graph.columnsY + 6 }}>
                  {t(`work.progress.columns.${column.kind}`, { number: column.step })}
                </span>
              ))}
              <Edges edges={graph.edges} chain={chain} width={graph.width} height={graph.height} />
              {graph.questions.map((item) => (
                <div
                  key={item.id}
                  className={`absolute flex flex-col gap-1 overflow-hidden rounded-lg border border-warning/60 bg-bg-tertiary px-3 py-2 ${dimmed(item.id) ? 'opacity-40' : ''}`}
                  style={place(item)}
                >
                  <span className="flex justify-between gap-2 text-xs text-warning">
                    <span className="tabular-nums">{item.id}</span>
                    <span className="truncate">{t('work.progress.needsAnswer')}</span>
                  </span>
                  <span className="line-clamp-2 break-words text-sm leading-tight text-text-display">{item.question.text}</span>
                </div>
              ))}
              {graph.nodes.map((node) => (
                <TaskNode
                  key={node.id}
                  context={context}
                  work={work}
                  node={node}
                  selected={node.id === selected?.id}
                  dimmed={dimmed(node.id)}
                  onSelect={() => setSelectedId((current) => current === node.id ? null : node.id)}
                />
              ))}
              {graph.final && (
                <div
                  className={`absolute flex flex-col items-center justify-center rounded-lg border border-dashed border-border-visible text-sm text-text-primary ${dimmed(FINAL_ID) ? 'opacity-40' : ''}`}
                  style={place(graph.final)}
                >
                  {t('work.progress.done')}
                  <span className="text-xs text-text-secondary">{t('work.progress.you')}</span>
                </div>
              )}
            </div>
          </div>
          <Legend short={work.flow === 'short'} />
        </div>
        <WorkProgressPanel context={context} work={work} graph={graph} selected={selected} onClear={() => setSelectedId(null)} />
      </div>
    </div>
  )
}
