import assert from 'node:assert/strict'
import test from 'node:test'
import type { WorkQuestion, WorkTask, WorkTaskStage } from '@shared/work'
import { FINAL_ID, buildWorkGraph, edgePath, type GraphBox, type GraphPoint, type WorkGraph } from './workGraph'
import { chainOf, longestPath, unblockRanking } from './workGraphAnalysis'

function task(number: number, workspaceId: string, dependsOn: number[] = [], stage: WorkTaskStage = 'implement'): WorkTask {
  return {
    id: `CLI-${number}`, workId: 'w', workspaceId, title: `Task ${number}`, description: '', criteria: [],
    dependsOn: dependsOn.map((other) => `CLI-${other}`), stage, evidence: [], rounds: [], failedRounds: 0,
    createdAt: '', updatedAt: '',
  }
}

function question(number: number, taskNumbers: number[]): WorkQuestion {
  return {
    id: `P${number}`, workId: 'w', stage: 'implement', text: '?', context: '', options: [], createdAt: '',
    taskIds: taskNumbers.map((other) => `CLI-${other}`),
  }
}

const mockTasks = [
  task(1, 'legacy'), task(2, 'web'), task(3, 'legacy', [], 'test'), task(4, 'web', [], 'review'),
  task(5, 'legacy', [1, 3]), task(6, 'web', [2, 4, 5]),
]
const mockQuestions = [question(2, [1]), question(1, [1, 2])]

/** Whether an orthogonal segment goes through the inside of a box. */
function crosses(from: GraphPoint, to: GraphPoint, box: GraphBox): boolean {
  return Math.max(from.x, to.x) > box.x && Math.min(from.x, to.x) < box.x + box.width
    && Math.max(from.y, to.y) > box.y && Math.min(from.y, to.y) < box.y + box.height
}

function assertClean(graph: WorkGraph): void {
  const boxes = [...graph.nodes, ...graph.questions, ...(graph.final ? [graph.final] : [])]
  for (const edge of graph.edges) {
    edge.points.slice(1).forEach((point, index) => {
      const previous = edge.points[index]
      assert.ok(previous.x === point.x || previous.y === point.y, `${edge.from}>${edge.to} is not orthogonal`)
      for (const box of boxes) {
        assert.ok(!crosses(previous, point, box), `${edge.from}>${edge.to} crosses the box at ${box.x},${box.y}`)
      }
    })
  }
  for (const [index, box] of boxes.entries()) {
    for (const other of boxes.slice(index + 1)) {
      const overlap = box.x < other.x + other.width && other.x < box.x + box.width
        && box.y < other.y + other.height && other.y < box.y + box.height
      assert.ok(!overlap, 'two boxes overlap')
    }
  }
}

const columnsOf = (graph: WorkGraph) => Object.fromEntries(graph.nodes.map((node) => [node.id, node.column]))
const namesOf = (graph: WorkGraph) => graph.columns.map((column) => column.kind)

test('places the tasks of the mock in lanes and dependency columns', () => {
  const graph = buildWorkGraph(['legacy', 'web'], mockTasks, mockQuestions)

  assert.deepEqual(graph.lanes.map((lane) => lane.workspaceId), [null, 'legacy', 'web'])
  assert.deepEqual(columnsOf(graph), { 'CLI-1': 0, 'CLI-2': 0, 'CLI-3': 0, 'CLI-4': 0, 'CLI-5': 1, 'CLI-6': 2 })
  assert.deepEqual(namesOf(graph), ['now', 'next', 'last'])
  assert.deepEqual(
    graph.edges.filter((edge) => edge.to === FINAL_ID).map((edge) => edge.from),
    ['CLI-6'],
  )
  assert.equal(graph.edges.filter((edge) => edge.question).length, 3)
  assertClean(graph)
  assert.deepEqual(longestPath(graph), ['CLI-1', 'CLI-5', 'CLI-6'])
})

test('ranks a question that stops two workspaces first, counting what waits behind', () => {
  const ranking = unblockRanking(buildWorkGraph(['legacy', 'web'], mockTasks, mockQuestions))
  assert.deepEqual(ranking.map((item) => item.question.id), ['P1', 'P2'])
  assert.deepEqual(ranking[0].blocks, ['CLI-1', 'CLI-2'])
  assert.deepEqual(ranking[0].behind, ['CLI-5', 'CLI-6'])
})

test('follows the whole chain of a task and leaves the rest out', () => {
  const graph = buildWorkGraph(['legacy', 'web'], mockTasks, mockQuestions)
  assert.deepEqual(
    [...chainOf(graph, 'CLI-5')].sort(),
    ['CLI-1', 'CLI-3', 'CLI-5', 'CLI-6', 'P1', 'P2', FINAL_ID].sort(),
  )
  assert.ok(!chainOf(graph, 'CLI-3').has('CLI-2'))
})

test('takes a dependency that skips columns around the cards in between', () => {
  // Every row between CLI-1 and CLI-4 has a card, so the line needs the channel below the row.
  const tasks = [task(1, 'web'), task(2, 'web', [1]), task(3, 'web', [2]), task(4, 'web', [1, 3])]
  const graph = buildWorkGraph(['web'], tasks, [])
  const skip = graph.edges.find((edge) => edge.from === 'CLI-1' && edge.to === 'CLI-4')!
  assert.equal(skip.points.length, 6)
  assertClean(graph)
  assert.deepEqual(namesOf(graph), ['now', 'next', 'step', 'last'])
})

test('stays clean with several questions and dependencies across lanes', () => {
  const tasks = [
    task(1, 'a'), task(2, 'a'), task(3, 'b'), task(4, 'b', [1]), task(5, 'c', [1, 3]), task(6, 'a', [4]),
    task(7, 'c'), task(8, 'b', [2, 5, 6]),
  ]
  const questions = [question(1, [3, 7]), question(2, [2]), question(3, [1]), question(4, [5, 8]), question(5, [])]
  assertClean(buildWorkGraph(['a', 'b', 'c'], tasks, questions))
})

test('connects loose tasks to the end, across any columns in the way', () => {
  const graph = buildWorkGraph(['web'], [task(1, 'web'), task(2, 'web'), task(3, 'web', [1])], [])
  assert.deepEqual(graph.edges.filter((edge) => edge.to === FINAL_ID).map((edge) => edge.from).sort(), ['CLI-2', 'CLI-3'])
  assert.equal(graph.lanes.length, 1)
  assertClean(graph)

  const loose = buildWorkGraph(['web'], [task(1, 'web'), task(2, 'web')], [])
  assert.deepEqual(namesOf(loose), ['now'])
  assert.deepEqual(longestPath(loose), ['CLI-1'])
})

test('keeps columns as tasks finish and renames them', () => {
  const tasks = [task(1, 'web', [], 'done'), task(2, 'web', [1]), task(3, 'web', [2])]
  const graph = buildWorkGraph(['web'], tasks, [])
  assert.deepEqual(columnsOf(graph), { 'CLI-1': 0, 'CLI-2': 1, 'CLI-3': 2 })
  assert.deepEqual(namesOf(graph), ['done', 'now', 'next'])
  assert.ok(graph.edges.find((edge) => edge.from === 'CLI-1')!.finished)
  assert.deepEqual(longestPath(graph), ['CLI-2', 'CLI-3'])

  const all = buildWorkGraph(['web'], tasks.map((item) => ({ ...item, stage: 'done' as const })), [question(1, [2])])
  assert.deepEqual(namesOf(all), ['done', 'done', 'done'])
  assert.deepEqual(longestPath(all), [])
  assert.deepEqual(all.questions[0].taskIds, [])
})

test('leaves discarded tasks out, along with what depended on them', () => {
  const tasks = [task(1, 'web', [], 'discarded'), task(2, 'web', [1]), task(3, 'legacy', [], 'discarded')]
  const graph = buildWorkGraph(['legacy', 'web'], tasks, [])
  assert.deepEqual(columnsOf(graph), { 'CLI-2': 0 })
  assert.deepEqual(graph.nodes[0].dependsOn, [])
  assert.deepEqual(graph.lanes.map((lane) => lane.workspaceId), ['web'])

  const empty = buildWorkGraph(['web'], [task(1, 'web', [], 'discarded')], [])
  assert.equal(empty.nodes.length, 0)
  assert.equal(empty.final, null)
})

test('rounds the corners of a path', () => {
  assert.equal(edgePath([{ x: 0, y: 0 }, { x: 20, y: 0 }]), 'M0 0L20 0')
  assert.equal(edgePath([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }]), 'M0 0L12 0Q20 0 20 8L20 30')
})

test('lines reach a card in the order of their origins and a level one goes straight', () => {
  const graph = buildWorkGraph(['legacy', 'web'], mockTasks, mockQuestions)
  const arrival = (from: string, to: string) => graph.edges.find((edge) => edge.from === from && edge.to === to)!.points

  const last = ['CLI-5', 'CLI-2', 'CLI-4'].map((id) => arrival(id, 'CLI-6').at(-1)!.y)
  assert.deepEqual(last, [...last].sort((left, right) => left - right))
  assert.equal(arrival('CLI-2', 'CLI-6').length, 2)
  assert.equal(arrival('CLI-1', 'CLI-5').length, 2)
})

test('of two tasks in one row the nearest reaches the end straight and the other from below', () => {
  const graph = buildWorkGraph(['legacy', 'web'], [task(1, 'legacy'), task(2, 'web'), task(3, 'legacy'), task(4, 'web', [3])], [])
  const arrival = (from: string) => graph.edges.find((edge) => edge.from === from && edge.to === FINAL_ID)!.points

  assert.equal(arrival('CLI-4').length, 2)
  assert.ok(arrival('CLI-2').at(-1)!.y > arrival('CLI-4').at(-1)!.y)
  assert.ok(arrival('CLI-1').at(-1)!.y < arrival('CLI-4').at(-1)!.y)
  assertClean(graph)
})
