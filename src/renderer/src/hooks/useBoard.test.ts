import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { BoardState, BoardTask } from '@shared/types'
import { i18n, initializeI18n } from '../i18n'
import { clickButton, flushReact, installTestDom, pressKey, typeInput } from '../testing/testDom'

const document = installTestDom()

const calls: unknown[][] = []
function boardCall(name: string): (...args: unknown[]) => Promise<BoardState> {
  return async (...args) => {
    calls.push([name, ...args])
    return { enabled: true, tasks: [] }
  }
}
Object.assign(globalThis, {
  electron: {
    board: {
      enable: boardCall('enable'),
      createUserTask: boardCall('create'),
      deleteBacklogTask: boardCall('delete'),
      rejectReviewTask: boardCall('reject'),
    },
  },
})

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { AppDialogHost } = await import('../components/AppDialogHost')
const { useCanvasStore } = await import('../store/canvasStore')
const { useBoard } = await import('./useBoard')

useCanvasStore.setState({ activeWorkspaceId: 'one' })

let board!: ReturnType<typeof useBoard>
function Probe(): null {
  board = useBoard()
  return null
}

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
root.render(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(AppDialogHost)))
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

const task = { id: 'task-1', title: 'Fix it' } as BoardTask

function reviewTasks(count: number): BoardState {
  return {
    enabled: true,
    tasks: Array.from({ length: count }, (_, index) => ({ ...task, id: `task-${index}`, status: 'review' as const })),
  }
}

test('labels the tasks waiting for review', async () => {
  for (const [count, label] of [[0, null], [3, '3'], [9, '9'], [10, '9+']] as const) {
    board.setBoardState(reviewTasks(count))
    await flushReact()
    assert.equal(board.boardReviewLabel, label)
    assert.equal(board.boardReviewCount, count)
  }

  board.resetBoard()
  await flushReact()
  assert.equal(board.boardEnabled, false)
  assert.equal(board.boardReviewLabel, null)
})

test('enables a disabled board and captures a task once it is enabled', async () => {
  calls.length = 0
  void board.pressBoardButton()
  await flushReact()
  assert.deepEqual(calls.splice(0), [['enable', 'one']])
  assert.equal(board.boardEnabled, true)
  assert.equal(useCanvasStore.getState().viewMode, 'board')

  void board.pressBoardButton()
  await flushReact()
  assert.match(document.body.textContent ?? '', new RegExp(i18n.t('ui.captureTaskTitle')))
  assert.deepEqual(calls, [])
  await pressKey('Escape')
})

test('creates a task only with both a title and its detail', async () => {
  calls.length = 0
  void board.handleCreateBoardTask()
  await flushReact()
  await pressKey('Escape')
  assert.equal(document.body.textContent, '')

  void board.handleCreateBoardTask()
  await flushReact()
  await typeInput('Title')
  await clickButton(i18n.t('common.continue'))
  await pressKey('Escape')
  assert.deepEqual(calls, [])

  void board.handleCreateBoardTask()
  await flushReact()
  await typeInput('Title')
  await clickButton(i18n.t('common.continue'))
  await typeInput('Detail')
  await clickButton(i18n.t('ui.createTask'))
  assert.deepEqual(calls, [['create', 'one', { title: 'Title', task: 'Detail' }]])
})

test('deletes a task only after confirming', async () => {
  calls.length = 0
  void board.deleteBacklogBoardTask(task)
  await flushReact()
  await clickButton(i18n.t('ui.keepTask'))
  assert.deepEqual(calls, [])

  void board.deleteBacklogBoardTask(task)
  await flushReact()
  await clickButton(i18n.t('common.delete'))
  assert.deepEqual(calls, [['delete', 'one', 'task-1']])
})

test('rejects a task only with a note', async () => {
  calls.length = 0
  void board.rejectReviewBoardTask(task)
  await flushReact()
  await pressKey('Enter')
  assert.match(document.body.textContent ?? '', new RegExp(i18n.t('ui.rejectTask')))
  await pressKey('Escape')
  assert.deepEqual(calls, [])

  void board.rejectReviewBoardTask(task)
  await flushReact()
  await typeInput('Missing tests')
  await clickButton(i18n.t('board.reject'))
  assert.deepEqual(calls, [['reject', 'one', { taskId: 'task-1', note: 'Missing tests' }]])
})

test('keeps the board of the new workspace when an answer for the previous one arrives late', async () => {
  useCanvasStore.setState({ activeWorkspaceId: 'one', viewMode: 'fullview' })
  board.setBoardState(reviewTasks(2))
  await flushReact()
  calls.length = 0

  const deleting = board.deleteBacklogBoardTask(task)
  await flushReact()
  useCanvasStore.setState({ activeWorkspaceId: 'two' })
  await flushReact()
  await clickButton(i18n.t('common.delete'))
  await deleting
  await flushReact()
  assert.deepEqual(calls, [['delete', 'one', 'task-1']])
  assert.equal(board.boardReviewCount, 2)

  useCanvasStore.setState({ activeWorkspaceId: 'one' })
  board.resetBoard()
  await flushReact()
  const enabling = board.pressBoardButton()
  useCanvasStore.setState({ activeWorkspaceId: 'two' })
  await enabling
  await flushReact()
  assert.equal(board.boardEnabled, false)
  assert.equal(useCanvasStore.getState().viewMode, 'fullview')
})
