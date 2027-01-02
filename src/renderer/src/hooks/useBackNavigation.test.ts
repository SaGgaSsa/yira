import assert from 'node:assert/strict'
import test from 'node:test'
import type { WorkRoute } from '../utils/workRoute'
import { PlaceHistory, type Place } from './useBackNavigation'

const home: Place = { view: 'home' }
const settings: Place = { view: 'settings' }
const workspace = (workspaceId: string): Place => ({ view: 'workspace', workspaceId })
const work = (route: WorkRoute): Place => ({ view: 'work', route })
const list = work({ name: 'list' })
const stages = work({ name: 'work', workId: 'w', focus: { view: 'stages' } })
const progress = work({ name: 'work', workId: 'w', focus: { view: 'progress', taskId: 'T-1' } })

const visiting = (first: Place, ...rest: Place[]): PlaceHistory => {
  const history = new PlaceHistory(first)
  for (const place of rest) history.visit(place)
  return history
}
const all = () => true

test('goes back page by page from a session to the work it was opened from, and forward again', () => {
  const history = visiting(home, list, stages, progress, workspace('a'))
  assert.deepEqual([1, 2, 3, 4, 5].map(() => history.travel('back', all)), [progress, stages, list, home, null])
  assert.deepEqual(history.travel('forward', all), list)
  // The screen reports the place it was sent to, which is not a new visit.
  history.visit(list)
  assert.deepEqual(history.travel('forward', all), stages)
  history.visit(workspace('b'))
  assert.equal(history.travel('forward', all), null)
  assert.deepEqual(history.travel('back', all), stages)
})

test('never goes back to Settings or to a form', () => {
  const closed = visiting(home, list, settings, list)
  assert.deepEqual(closed.travel('back', all), home)

  const created = visiting(list, work({ name: 'new' }), stages)
  assert.deepEqual(created.travel('back', all), list)
  assert.deepEqual(created.travel('forward', all), stages)

  const task = work({ name: 'work', workId: 'w', focus: { view: 'stages', newTask: { title: 'T', description: '' } } })
  assert.deepEqual(visiting(list, task, progress).travel('back', all), list)
  assert.deepEqual(visiting(list, settings).travel('back', all), list)
})

test('skips what can no longer be shown', () => {
  const history = visiting(list, workspace('closed'), stages)
  assert.deepEqual(history.travel('back', (place) => place.view !== 'workspace'), list)
  assert.equal(history.travel('back', all), null)
})
