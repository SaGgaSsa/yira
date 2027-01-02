export interface NewWorkDraft {
  title: string
  objective: string
  workspaceIds: string[]
  /** Pending entries already marked. */
  pendingIds?: string[]
}

export interface NewTaskDraft {
  title: string
  description: string
  workspaceId?: string
  /** Pending entry the task applies. */
  pendingId?: string
}

export type WorkDetailView = 'stages' | 'progress'

/** What to show first in the page of a work. */
export interface WorkFocus {
  taskId?: string
  newTask?: NewTaskDraft
  /** Without it, the page chooses. */
  view?: WorkDetailView
}

/** A page of the Work view. */
export type WorkRoute =
  | { name: 'list' }
  | { name: 'decisions' }
  | { name: 'new'; draft?: NewWorkDraft }
  | { name: 'work'; workId: string; focus?: WorkFocus }
  | { name: 'finish'; workId: string }

/** Last view of a work the user chose, kept while the app runs. */
let rememberedView: WorkDetailView = 'stages'

export function rememberWorkView(view: WorkDetailView): void {
  rememberedView = view
}

/** A task is read under the graph; its form is among the stages. */
export function workViewOf(focus: WorkFocus | undefined): WorkDetailView {
  return focus?.view ?? (focus?.taskId ? 'progress' : focus?.newTask ? 'stages' : rememberedView)
}
