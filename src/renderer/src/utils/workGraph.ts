import type { WorkQuestion, WorkTask } from '@shared/work'

export const GRAPH = {
  nodeW: 200,
  nodeH: 98,
  questionH: 84,
  padLeft: 48,
  padRight: 12,
  /** Free corridor left of each column, where vertical lines run. */
  gapX: 56,
  /** Free channel below each row of cards, where lines that skip columns run. */
  gapY: 14,
  laneHeader: 34,
  lanePad: 14,
  questionPad: 16,
  laneGap: 8,
  columnsH: 28,
  finalW: 84,
  finalH: 64,
  radius: 8,
} as const

/** Id of the last node, where the tasks nothing waits for arrive. */
export const FINAL_ID = 'done'

export interface GraphPoint { x: number; y: number }
export interface GraphBox { x: number; y: number; width: number; height: number }

export interface GraphNode extends GraphBox {
  id: string
  task: WorkTask
  column: number
  /** Drawn tasks only: discarded ones neither block nor show. */
  dependsOn: string[]
  dependents: string[]
}

export interface GraphQuestion extends GraphBox {
  id: string
  question: WorkQuestion
  /** Unfinished drawn tasks it stops. */
  taskIds: string[]
}

export interface GraphLane extends GraphBox {
  /** Null for the user's lane. */
  workspaceId: string | null
}

export interface GraphColumn {
  kind: 'done' | 'now' | 'next' | 'last' | 'step'
  step: number
  x: number
}

export interface GraphEdge {
  from: string
  to: string
  points: GraphPoint[]
  question: boolean
  /** Starts in a finished task. */
  finished: boolean
}

export interface WorkGraph {
  width: number
  height: number
  columnsY: number
  lanes: GraphLane[]
  columns: GraphColumn[]
  nodes: GraphNode[]
  questions: GraphQuestion[]
  edges: GraphEdge[]
  final: GraphBox | null
}

export function taskNumber(id: string): number {
  return Number(id.slice(id.lastIndexOf('-') + 1)) || 0
}

function byNumber(left: WorkTask, right: WorkTask): number {
  return taskNumber(left.id) - taskNumber(right.id)
}

/** Longest chain of dependencies before each task, finished or not, so cards do not move as work advances. */
function columnsOf(tasks: readonly WorkTask[]): Map<string, number> {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const depths = new Map<string, number>()
  const visiting = new Set<string>()
  const depthOf = (id: string): number => {
    const known = depths.get(id)
    if (known !== undefined) return known
    // A cycle cannot be drawn left to right; cut it instead of looping.
    if (visiting.has(id)) return -1
    visiting.add(id)
    const depth = byId.get(id)!.dependsOn
      .filter((dependency) => byId.has(dependency))
      .reduce((max, dependency) => Math.max(max, depthOf(dependency) + 1), 0)
    visiting.delete(id)
    depths.set(id, depth)
    return depth
  }
  for (const task of tasks) depthOf(task.id)
  return depths
}

function nameColumns(count: number, unfinished: ReadonlySet<number>): Array<Pick<GraphColumn, 'kind' | 'step'>> {
  const all = Array.from({ length: count }, (_, index) => index)
  const first = all.find((index) => unfinished.has(index))
  return all.map((index) => {
    if (first === undefined || index < first) return { kind: 'done', step: 0 }
    const step = index - first + 1
    if (step === 1) return { kind: 'now', step }
    if (index === count - 1 && count - first > 2) return { kind: 'last', step }
    return { kind: step === 2 ? 'next' : 'step', step }
  })
}

const columnX = (column: number): number => GRAPH.padLeft + column * (GRAPH.nodeW + GRAPH.gapX)

/** A vertical track in the corridor left of a column; lines from different origins use different ones. */
const trackX = (column: number, origin: number): number => columnX(column) - GRAPH.gapX + 12 + (origin % 5) * 8

interface Placed {
  node: GraphNode
  lane: number
  row: number
}

export function buildWorkGraph(
  workspaceIds: readonly string[],
  tasks: readonly WorkTask[],
  openQuestions: readonly WorkQuestion[],
): WorkGraph {
  const drawn = tasks.filter((task) => task.stage !== 'discarded').sort(byNumber)
  const ids = new Set(drawn.map((task) => task.id))
  const depths = columnsOf(drawn)
  const columnCount = drawn.length === 0 ? 0 : Math.max(...depths.values()) + 1
  const unfinished = new Set(drawn.filter((task) => task.stage !== 'done').map((task) => depths.get(task.id)!))

  const lanes: GraphLane[] = []
  let height = 0
  const addLane = (workspaceId: string | null, laneHeight: number): GraphLane => {
    const lane = { workspaceId, x: 0, y: height, width: 0, height: laneHeight }
    lanes.push(lane)
    height += laneHeight + GRAPH.laneGap
    return lane
  }

  const asked = openQuestions.map((question) => ({
    question,
    taskIds: question.taskIds.filter((id) => drawn.some((task) => task.id === id && task.stage !== 'done')),
  }))
  if (asked.length > 0) addLane(null, GRAPH.laneHeader + GRAPH.questionH + GRAPH.questionPad)
  const questions: GraphQuestion[] = asked.map(({ question, taskIds }, index) => ({
    id: question.id,
    question,
    taskIds,
    x: columnX(index),
    y: GRAPH.laneHeader,
    width: GRAPH.nodeW,
    height: GRAPH.questionH,
  }))

  const columnsY = height
  height += GRAPH.columnsH

  // Rows line up across columns, so the channel below a row is free from side to side.
  const placed = new Map<string, Placed>()
  const laneIds = [...new Set([...workspaceIds, ...drawn.map((task) => task.workspaceId)])]
    .filter((workspaceId) => drawn.some((task) => task.workspaceId === workspaceId))
  laneIds.forEach((workspaceId) => {
    const own = drawn.filter((task) => task.workspaceId === workspaceId)
    const stacks = Array.from({ length: columnCount }, (_, column) => own.filter((task) => depths.get(task.id) === column))
    const rows = Math.max(...stacks.map((stack) => stack.length))
    const laneIndex = lanes.length
    const lane = addLane(workspaceId, GRAPH.laneHeader + rows * GRAPH.nodeH + (rows - 1) * GRAPH.gapY + GRAPH.lanePad)
    stacks.forEach((stack, column) => stack.forEach((task, row) => {
      placed.set(task.id, {
        lane: laneIndex,
        row,
        node: {
          id: task.id,
          task,
          column,
          dependsOn: task.dependsOn.filter((id) => ids.has(id) && depths.get(id)! < column),
          dependents: [],
          x: columnX(column),
          y: lane.y + GRAPH.laneHeader + row * (GRAPH.nodeH + GRAPH.gapY),
          width: GRAPH.nodeW,
          height: GRAPH.nodeH,
        },
      })
    }))
  })

  const nodes = drawn.map((task) => placed.get(task.id)!.node)
  for (const node of nodes) {
    for (const id of node.dependsOn) placed.get(id)!.node.dependents.push(node.id)
  }

  const occupied = new Set([...placed.values()].map(({ node, lane, row }) => `${lane}:${row}:${node.column}`))
  const rowIsFree = (at: { lane: number; row: number }, from: number, to: number): boolean => (
    Array.from({ length: Math.max(0, to - from - 1) }, (_, index) => from + 1 + index)
      .every((column) => !occupied.has(`${at.lane}:${at.row}:${column}`))
  )

  /** Right side of a task to the left side of something further right, through free space only. */
  const route = (
    source: Placed,
    target: { column: number; lane: number; row: number; x: number; y: number },
    origin: number,
  ): GraphPoint[] => {
    const start = { x: source.node.x + source.node.width, y: source.node.y + source.node.height / 2 }
    const end = { x: target.x - 2, y: target.y }
    const from = source.node.column
    const to = target.column
    const adjacent = to === from + 1
    if (Math.abs(start.y - end.y) < 1 && (adjacent || rowIsFree(source, from, to))) return [start, { x: end.x, y: start.y }]
    const corridor = (x: number): GraphPoint[] => [start, { x, y: start.y }, { x, y: end.y }, end]
    if (adjacent || rowIsFree(source, from, to)) return corridor(trackX(to, origin))
    if (rowIsFree(target, from, to)) return corridor(trackX(from + 1, origin))
    const channel = source.node.y + source.node.height + GRAPH.gapY / 2
    const out = trackX(from + 1, origin)
    const back = trackX(to, origin)
    return [start, { x: out, y: start.y }, { x: out, y: channel }, { x: back, y: channel }, { x: back, y: end.y }, end]
  }

  // The last node sits level with the deepest task that nothing waits for.
  const sinks = nodes.filter((node) => node.dependents.length === 0)
  const anchor = [...sinks].sort((left, right) => right.column - left.column || left.y - right.y)[0]
  const final = anchor
    ? { x: columnX(columnCount), y: anchor.y + anchor.height / 2 - GRAPH.finalH / 2, width: GRAPH.finalW, height: GRAPH.finalH }
    : null

  // A question above its own column drops straight; others go down a corridor and enter from the left.
  const fromAbove = (node: GraphNode): boolean => !nodes.some((other) => other.column === node.column && other.y < node.y)
  const incoming = new Map<string, string[]>()
  const enter = (to: string, from: string) => incoming.set(to, [...(incoming.get(to) ?? []), from])
  for (const node of nodes) for (const id of node.dependsOn) enter(node.id, id)
  for (const question of questions) {
    for (const id of question.taskIds) if (!fromAbove(placed.get(id)!.node)) enter(id, question.id)
  }
  if (final) for (const sink of sinks) enter(FINAL_ID, sink.id)

  /** Spreads the lines that arrive at the same card, top to bottom like their origins; a level one goes straight. */
  const entryY = (box: GraphBox, to: string, from: string): number => {
    const middle = box.y + box.height / 2
    // Questions sit above every task.
    const height = (id: string): number => {
      const source = placed.get(id)?.node
      return source ? source.y + source.height / 2 : 0
    }
    // In one row the nearest task has the free way; the ones behind it come from the channel below.
    const all = [...(incoming.get(to) ?? [from])].sort((left, right) => (
      height(left) - height(right) || (placed.get(right)?.node.column ?? 0) - (placed.get(left)?.node.column ?? 0)
    ))
    const level = all.findIndex((id) => Math.abs(height(id) - middle) < 1)
    const center = level >= 0 ? level : (all.length - 1) / 2
    const farthest = Math.max(1, center, all.length - 1 - center)
    return middle + (all.indexOf(from) - center) * Math.min(22, (box.height / 2 - 12) / farthest)
  }

  const edges: GraphEdge[] = []
  const drops = new Map<string, number>()
  questions.forEach((question, index) => {
    for (const id of question.taskIds) {
      const { node } = placed.get(id)!
      const bottom = question.y + question.height
      const channel = bottom + 6 + (index % 3) * 4
      let points: GraphPoint[]
      if (fromAbove(node)) {
        const count = drops.get(id) ?? 0
        drops.set(id, count + 1)
        // Right of the lane and column names, which the drop passes by.
        const x = node.x + 120 + (count * 28) % 72
        const end = { x, y: node.y - 2 }
        const start = question.x === node.x
          ? [{ x, y: bottom }]
          : [{ x: question.x + 100, y: bottom }, { x: question.x + 100, y: channel }, { x, y: channel }]
        points = [...start, end]
      } else {
        const x = trackX(node.column, index)
        const y = entryY(node, id, question.id)
        const startX = question.x + 40
        points = [{ x: startX, y: bottom }, { x: startX, y: channel }, { x, y: channel }, { x, y }, { x: node.x - 2, y }]
      }
      edges.push({ from: question.id, to: id, points, question: true, finished: false })
    }
  })

  nodes.forEach((node, origin) => {
    const source = placed.get(node.id)!
    for (const id of node.dependents) {
      const target = placed.get(id)!
      const points = route(source, {
        column: target.node.column,
        lane: target.lane,
        row: target.row,
        x: target.node.x,
        y: entryY(target.node, id, node.id),
      }, origin)
      edges.push({ from: node.id, to: id, points, question: false, finished: node.task.stage === 'done' })
    }
    if (final && node.dependents.length === 0) {
      const level = placed.get(anchor.id)!
      const points = route(source, {
        column: columnCount,
        lane: level.lane,
        row: level.row,
        x: final.x,
        y: entryY(final, FINAL_ID, node.id),
      }, origin)
      edges.push({ from: node.id, to: FINAL_ID, points, question: false, finished: node.task.stage === 'done' })
    }
  })

  const right = Math.max(
    final ? final.x + final.width : 0,
    ...questions.map((question) => question.x + question.width),
  )
  const width = right + GRAPH.padRight
  for (const lane of lanes) lane.width = width
  const columns = nameColumns(columnCount, unfinished).map((column, index) => ({ ...column, x: columnX(index) }))

  return {
    width,
    height: Math.max(0, height - GRAPH.laneGap),
    columnsY,
    lanes,
    columns,
    nodes,
    questions,
    edges,
    final,
  }
}

/** SVG path through orthogonal points, with rounded corners. */
export function edgePath(points: readonly GraphPoint[], radius: number = GRAPH.radius): string {
  const move = (from: GraphPoint, to: GraphPoint, distance: number): GraphPoint => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
    return { x: from.x + (to.x - from.x) * distance / length, y: from.y + (to.y - from.y) * distance / length }
  }
  const [first, ...rest] = points
  let path = `M${first.x} ${first.y}`
  rest.forEach((point, index) => {
    const before = points[index]
    const after = rest[index + 1]
    if (!after) {
      path += `L${point.x} ${point.y}`
      return
    }
    const corner = Math.min(
      radius,
      Math.hypot(point.x - before.x, point.y - before.y) / 2,
      Math.hypot(after.x - point.x, after.y - point.y) / 2,
    )
    const enter = move(point, before, corner)
    const leave = move(point, after, corner)
    path += `L${enter.x} ${enter.y}Q${point.x} ${point.y} ${leave.x} ${leave.y}`
  })
  return path
}
