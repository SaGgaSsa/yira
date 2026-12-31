import type { WorkQuestion } from '@shared/work'
import { FINAL_ID, taskNumber, type GraphNode, type WorkGraph } from './workGraph'

function reach(graph: WorkGraph, taskId: string, next: (node: GraphNode) => string[]): Set<string> {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const found = new Set<string>()
  const visit = (id: string) => {
    const node = byId.get(id)
    for (const following of node ? next(node) : []) {
      if (found.has(following)) continue
      found.add(following)
      visit(following)
    }
  }
  visit(taskId)
  return found
}

/** The task, everything before and after it, the questions that stop any of them and the last node. */
export function chainOf(graph: WorkGraph, taskId: string): Set<string> {
  const chain = new Set([
    taskId,
    ...reach(graph, taskId, (node) => node.dependsOn),
    ...reach(graph, taskId, (node) => node.dependents),
  ])
  for (const question of graph.questions) {
    if (question.taskIds.some((id) => chain.has(id))) chain.add(question.id)
  }
  chain.add(FINAL_ID)
  return chain
}

/** Longest chain of unfinished tasks, in order. */
export function longestPath(graph: WorkGraph): string[] {
  const open = graph.nodes.filter((node) => node.task.stage !== 'done')
  const paths = new Map<string, string[]>()
  let longest: string[] = []
  // A dependency is always in an earlier column, so this order has its path ready.
  for (const node of [...open].sort((left, right) => left.column - right.column)) {
    const before = node.dependsOn
      .map((id) => paths.get(id) ?? [])
      .reduce((best, path) => path.length > best.length ? path : best, [] as string[])
    const path = [...before, node.id]
    paths.set(node.id, path)
    if (path.length > longest.length) longest = path
  }
  return longest
}

export interface GraphUnblock {
  question: WorkQuestion
  /** Tasks it stops, and the unfinished ones waiting behind those. */
  blocks: string[]
  behind: string[]
}

/** Open questions, the one that frees the most tasks first. */
export function unblockRanking(graph: WorkGraph): GraphUnblock[] {
  const finished = new Set(graph.nodes.filter((node) => node.task.stage === 'done').map((node) => node.id))
  return graph.questions
    .map(({ question, taskIds }) => {
      const behind = new Set<string>()
      for (const id of taskIds) {
        for (const following of reach(graph, id, (node) => node.dependents)) {
          if (!finished.has(following) && !taskIds.includes(following)) behind.add(following)
        }
      }
      return {
        question,
        blocks: taskIds,
        behind: [...behind].sort((left, right) => taskNumber(left) - taskNumber(right)),
      }
    })
    .sort((left, right) => (right.blocks.length + right.behind.length) - (left.blocks.length + left.behind.length))
}
