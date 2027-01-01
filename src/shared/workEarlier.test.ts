import assert from 'node:assert/strict'
import test from 'node:test'

import type { Work, WorkDecision, WorkNotDone, WorkTask } from './work'
import { earlierEntries, searchText } from './workEarlier'

const day = (number: number): string => `2026-12-0${number}T00:00:00.000Z`

const work = (id: string, patch: Partial<Work> = {}) => (
  { id, workspaceIds: ['api'], phase: 'tasks', ...patch } as Work
)
const task = (id: string, workId: string, patch: Partial<WorkTask> = {}) => (
  { id, workId, workspaceId: 'api', stage: 'implement', ...patch } as WorkTask
)
const decision = (id: string, workId: string, patch: Partial<WorkDecision> = {}) => (
  { id, workId, state: 'accepted', createdAt: day(1), areas: ['ui'], ...patch } as WorkDecision
)
const notDone = (id: string, workId: string, patch: Partial<WorkNotDone> = {}) => (
  { id, workId, createdAt: day(1), ...patch } as WorkNotDone
)

test('gives what other works settled in the same workspaces, latest first', () => {
  const snapshot = {
    works: [
      work('own'),
      work('running'),
      work('both', { workspaceIds: ['web', 'api'] }),
      work('web', { workspaceIds: ['web'] }),
      work('dropped', { phase: 'discarded' }),
    ],
    tasks: [
      task('web-task', 'both', { workspaceId: 'web' }),
      task('discarded-task', 'running', { stage: 'discarded' }),
      task('done-in-dropped', 'dropped', { stage: 'done' }),
    ],
    decisions: [
      decision('accepted', 'running'),
      decision('whole-work', 'both', { createdAt: day(3) }),
      decision('to-review', 'running', { state: 'to-review' }),
      decision('replaced', 'running', { state: 'replaced' }),
      decision('own', 'own'),
      decision('other-workspace', 'web'),
      decision('task-elsewhere', 'both', { taskId: 'web-task' }),
      decision('of-discarded-task', 'running', { taskId: 'discarded-task' }),
      decision('of-discarded-work', 'dropped'),
      decision('done-before-discard', 'dropped', { taskId: 'done-in-dropped', createdAt: day(2) }),
    ],
    notDone: [notDone('left-out', 'dropped', { createdAt: day(4) }), notDone('own-left-out', 'own'), notDone('done-later', 'running')],
    includes: [
      { entryId: 'done-later', workId: 'both', doneAt: day(5) },
      { entryId: 'left-out', workId: 'both' },
      { entryId: 'accepted', workId: 'both', doneAt: day(5) },
    ],
  }

  assert.deepEqual(
    earlierEntries(snapshot, work('own')).map((entry) => entry.id),
    ['left-out', 'whole-work', 'done-before-discard', 'accepted'],
  )
})

test('leaves out details of a task, and takes those still to review once their task is done', () => {
  const snapshot = {
    works: [work('running'), work('dropped', { phase: 'discarded' })],
    tasks: [
      task('done', 'running', { stage: 'done' }),
      task('open', 'running'),
      task('dropped-task', 'running', { stage: 'discarded' }),
    ],
    decisions: [
      decision('detail', 'running', { taskId: 'done', areas: undefined }),
      decision('general', 'running', { taskId: 'done', areas: [] }),
      decision('reviewed-later', 'running', { taskId: 'done', state: 'to-review', createdAt: day(2) }),
      decision('unfinished', 'running', { taskId: 'open', state: 'to-review' }),
      decision('dropped-review', 'running', { taskId: 'dropped-task', state: 'to-review' }),
      decision('no-task', 'running', { state: 'to-review' }),
      decision('replaced', 'running', { taskId: 'done', state: 'replaced' }),
    ],
    notDone: [],
    includes: [],
  }

  assert.deepEqual(earlierEntries(snapshot, work('own')).map((entry) => entry.id), ['reviewed-later', 'general'])
})

test('compares text without case or accents', () => {
  assert.equal(searchText('Búsqueda AÑO'), 'busqueda ano')
})
