import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getBoardReviewCount } from '@shared/board'
import type { BoardState, BoardTask } from '@shared/types'
import { requestConfirm, requestPrompt } from '../components/AppDialogHost'
import { useCanvasStore } from '../store/canvasStore'

const EMPTY_BOARD_STATE: BoardState = {
  enabled: false,
  tasks: [],
}

/**
 * Board of the active workspace and the actions on it. Loading and clearing it when the
 * workspace changes is the caller's job, through `setBoardState` and `resetBoard`.
 */
export function useBoard() {
  const { t } = useTranslation()
  const activeWorkspaceId = useCanvasStore((s) => s.activeWorkspaceId)
  const activeWorkspaceType = useCanvasStore((s) => s.activeWorkspaceConfig.type)
  const setBoardVisible = useCanvasStore((s) => s.setBoardVisible)
  const setViewMode = useCanvasStore((s) => s.setViewMode)
  const [boardState, setBoardState] = useState<BoardState>(EMPTY_BOARD_STATE)

  const resetBoard = useCallback(() => setBoardState(EMPTY_BOARD_STATE), [])
  // The user can switch workspace while a dialog or a request is open: that answer is for another board.
  const applyBoard = useCallback((workspaceId: string, board: BoardState): boolean => {
    if (useCanvasStore.getState().activeWorkspaceId !== workspaceId) return false
    setBoardState(board)
    return true
  }, [])

  const boardEnabled = boardState.enabled
  const boardReviewCount = useMemo(() => getBoardReviewCount(boardState), [boardState])
  const boardReviewLabel = boardReviewCount > 0 ? (boardReviewCount > 9 ? '9+' : String(boardReviewCount)) : null

  const closeBoard = useCallback(() => {
    setBoardVisible(false)
    setViewMode(activeWorkspaceType === 'grid' ? 'gridview' : 'fullview')
  }, [activeWorkspaceType, setBoardVisible, setViewMode])
  const openBoard = useCallback(() => {
    setBoardVisible(true)
    setViewMode('board')
  }, [setBoardVisible, setViewMode])

  const handleCreateBoardTask = useCallback(async () => {
    if (!activeWorkspaceId) return
    const title = await requestPrompt({
      title: t('ui.newTask'),
      message: t('ui.captureTaskTitle'),
      confirmLabel: t('common.continue'),
      placeholder: t('ui.title'),
    })
    if (!title) return
    const task = await requestPrompt({
      title: t('ui.taskDetails'),
      message: t('ui.captureWork'),
      confirmLabel: t('ui.createTask'),
      placeholder: t('ui.task'),
    })
    if (!task) return
    const nextBoard = await window.electron.board.createUserTask(activeWorkspaceId, { title, task })
    if (applyBoard(activeWorkspaceId, nextBoard)) openBoard()
  }, [activeWorkspaceId, applyBoard, openBoard, t])

  /** Enables the board on its first use; afterwards it captures a new task. */
  const pressBoardButton = useCallback(async () => {
    if (!activeWorkspaceId) return
    if (!boardState.enabled) {
      const nextBoard = await window.electron.board.enable(activeWorkspaceId)
      if (applyBoard(activeWorkspaceId, nextBoard)) openBoard()
      return
    }
    await handleCreateBoardTask()
  }, [activeWorkspaceId, applyBoard, boardState.enabled, handleCreateBoardTask, openBoard])

  const updateBoardTask = useCallback((taskId: string, patch: { title?: string; task?: string }) => {
    if (!activeWorkspaceId) return
    window.electron.board.updateUserTask(activeWorkspaceId, { taskId, ...patch })
      .then((board) => { applyBoard(activeWorkspaceId, board) })
      .catch((error) => console.error('[board] update task failed', error))
  }, [activeWorkspaceId, applyBoard])

  const addBoardNote = useCallback((taskId: string, note: string) => {
    if (!activeWorkspaceId) return
    window.electron.board.addUserNote(activeWorkspaceId, { taskId, note })
      .then((board) => { applyBoard(activeWorkspaceId, board) })
      .catch((error) => console.error('[board] add note failed', error))
  }, [activeWorkspaceId, applyBoard])

  const deleteBacklogBoardTask = useCallback(async (task: BoardTask) => {
    if (!activeWorkspaceId) return
    const confirmed = await requestConfirm({
      title: t('ui.deleteTask'),
      message: t('ui.deleteTaskMessage', { title: task.title }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('ui.keepTask'),
      danger: true,
    })
    if (!confirmed) return
    applyBoard(activeWorkspaceId, await window.electron.board.deleteBacklogTask(activeWorkspaceId, task.id))
  }, [activeWorkspaceId, applyBoard, t])

  const approveReviewBoardTask = useCallback(async (task: BoardTask) => {
    if (!activeWorkspaceId) return
    applyBoard(activeWorkspaceId, await window.electron.board.approveReviewTask(activeWorkspaceId, task.id))
  }, [activeWorkspaceId, applyBoard])

  const rejectReviewBoardTask = useCallback(async (task: BoardTask) => {
    if (!activeWorkspaceId) return
    const note = await requestPrompt({
      title: t('ui.rejectTask'),
      message: t('ui.rejectTaskMessage', { title: task.title }),
      confirmLabel: t('board.reject'),
      placeholder: t('ui.requiredNote'),
      danger: true,
    })
    if (!note) return
    applyBoard(activeWorkspaceId, await window.electron.board.rejectReviewTask(activeWorkspaceId, { taskId: task.id, note }))
  }, [activeWorkspaceId, applyBoard, t])

  return {
    boardState,
    setBoardState,
    resetBoard,
    boardEnabled,
    boardReviewCount,
    boardReviewLabel,
    openBoard,
    closeBoard,
    pressBoardButton,
    handleCreateBoardTask,
    updateBoardTask,
    addBoardNote,
    deleteBacklogBoardTask,
    approveReviewBoardTask,
    rejectReviewBoardTask,
  }
}
