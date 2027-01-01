import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import type { AgentPromptImageAttachment, AgentProvider } from '@shared/types'
import type {
  Work,
  WorkArea,
  WorkAuthor,
  WorkDecision,
  WorkDecisionLink,
  WorkEvent,
  WorkFlow,
  WorkInclude,
  WorkMessage,
  WorkNotDone,
  WorkPhase,
  WorkQuestion,
  WorkSession,
  WorkSnapshot,
  WorkStage,
  WorkTask,
  WorkTaskStage,
} from '@shared/work'
import type { WorkStageBots } from '@shared/workBots'
import { WorkError } from './workStoreContract'

export type Row = Record<string, SQLOutputValue>

const text = (value: SQLOutputValue | undefined): string => String(value)
const json = <T>(value: SQLOutputValue | undefined): T => JSON.parse(String(value)) as T

function toWork(row: Row, workspaceIds: string[]): Work {
  const environmentIds = json<string[]>(row.environments)
  const images = json<AgentPromptImageAttachment[]>(row.images)
  const bots = json<WorkStageBots>(row.bots)
  return {
    id: text(row.id),
    key: text(row.work_key),
    title: text(row.title),
    objective: text(row.objective),
    ...(images.length > 0 ? { images } : {}),
    criteria: json<string[]>(row.criteria),
    workspaceIds,
    ...(environmentIds.length > 0 ? { environmentIds } : {}),
    ...(Object.keys(bots).length > 0 ? { bots } : {}),
    flow: text(row.flow) as WorkFlow,
    phase: text(row.phase) as WorkPhase,
    design: json<Work['design']>(row.design),
    ...(row.discard_reason === null ? {} : { discardReason: text(row.discard_reason) }),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }
}

function toTask(row: Row): WorkTask {
  return {
    id: text(row.id),
    workId: text(row.work_id),
    workspaceId: text(row.workspace_id),
    title: text(row.title),
    description: text(row.description),
    criteria: json<string[]>(row.criteria),
    dependsOn: json<string[]>(row.depends_on),
    stage: text(row.stage) as WorkTaskStage,
    evidence: json<WorkTask['evidence']>(row.evidence),
    ...(row.how_to_try === null ? {} : { howToTry: text(row.how_to_try) }),
    ...(row.data === null ? {} : { data: json<WorkTask['data']>(row.data) }),
    ...(row.trials === null ? {} : { trials: json<WorkTask['trials']>(row.trials) }),
    ...(row.report === null ? {} : { report: json<WorkTask['report']>(row.report) }),
    rounds: json<WorkTask['rounds']>(row.rounds),
    failedRounds: Number(row.failed_rounds),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }
}

function toQuestion(row: Row, taskIds: string[]): WorkQuestion {
  return {
    id: `P${Number(row.number)}`,
    workId: text(row.work_id),
    stage: text(row.stage) as WorkStage,
    text: text(row.text),
    context: text(row.context),
    options: json<string[]>(row.options),
    ...(row.recommended === null ? {} : { recommended: text(row.recommended) }),
    ...(row.areas === null ? {} : { areas: json<WorkArea[]>(row.areas) }),
    ...(row.answer === null ? {} : { answer: text(row.answer), answeredAt: text(row.answered_at) }),
    createdAt: text(row.created_at),
    taskIds,
  }
}

function toDecision(row: Row): WorkDecision {
  return {
    id: text(row.id),
    workId: text(row.work_id),
    ...(row.task_id === null ? {} : { taskId: text(row.task_id) }),
    stage: text(row.stage) as WorkStage,
    what: text(row.what),
    why: text(row.why),
    ...(row.areas === null ? {} : { areas: json<WorkArea[]>(row.areas) }),
    ifWrong: text(row.if_wrong),
    author: text(row.author) as WorkAuthor,
    state: text(row.state) as WorkDecision['state'],
    ...(row.replaced_by === null ? {} : { replacedBy: text(row.replaced_by) }),
    createdAt: text(row.created_at),
    ...(row.pending_at === null ? {} : { pendingAt: text(row.pending_at) }),
    ...(row.dismissed_at === null ? {} : { dismissedAt: text(row.dismissed_at) }),
    ...(row.link_entry === null ? {} : {
      link: { entryId: text(row.link_entry), relation: text(row.link_relation) as WorkDecisionLink['relation'] },
    }),
  }
}

function toInclude(row: Row): WorkInclude {
  return {
    entryId: text(row.entry_id),
    workId: text(row.work_id),
    ...(row.reported_by === null ? {} : { reportedBy: text(row.reported_by) }),
    ...(row.done_at === null ? {} : { doneAt: text(row.done_at) }),
  }
}

function toNotDone(row: Row): WorkNotDone {
  return {
    id: text(row.id),
    workId: text(row.work_id),
    ...(row.task_id === null ? {} : { taskId: text(row.task_id) }),
    stage: text(row.stage) as WorkStage,
    what: text(row.what),
    reason: text(row.reason),
    resumeWhen: text(row.resume_when),
    author: text(row.author) as WorkAuthor,
    createdAt: text(row.created_at),
    ...(row.dismissed_at === null ? {} : { dismissedAt: text(row.dismissed_at) }),
  }
}

function toSession(row: Row): WorkSession {
  return {
    tileId: text(row.tile_id),
    workspaceId: text(row.workspace_id),
    provider: text(row.provider) as AgentProvider,
    ...(row.bot_id === null ? {} : { botId: text(row.bot_id) }),
    ...(row.bot_name === null ? {} : { botName: text(row.bot_name) }),
    workId: text(row.work_id),
    ...(row.task_id === null ? {} : { taskId: text(row.task_id) }),
    stage: text(row.stage) as WorkStage,
    ...(row.environment_id === null ? {} : { environmentId: text(row.environment_id) }),
    ...(row.worktree_root === null ? {} : { worktreeRoot: text(row.worktree_root) }),
    openedAt: text(row.opened_at),
  }
}

function toMessage(row: Row): WorkMessage {
  return {
    id: text(row.id),
    workspaceId: text(row.workspace_id),
    tileId: text(row.tile_id),
    workId: text(row.work_id),
    ...(row.question_number === null ? {} : { questionId: `P${Number(row.question_number)}` }),
    text: text(row.text),
    createdAt: text(row.created_at),
    ...(row.delivered_at === null ? {} : { deliveredAt: text(row.delivered_at) }),
  }
}

function toEvent(row: Row): WorkEvent {
  return {
    id: Number(row.id),
    workId: text(row.work_id),
    ...(row.task_id === null ? {} : { taskId: text(row.task_id) }),
    type: text(row.type),
    author: text(row.author) as WorkAuthor,
    detail: text(row.detail),
    at: text(row.at),
  }
}

/** Read side of the store. The `require*` lookups throw WorkError when there is no match. */
export function createWorkReader(database: DatabaseSync) {
  const all = (sql: string, ...params: Array<string | number>): Row[] => database.prepare(sql).all(...params)
  const one = (sql: string, ...params: Array<string | number>): Row | undefined => database.prepare(sql).get(...params)

  const workspacesOf = (workId: string): string[] =>
    all('SELECT workspace_id FROM work_workspaces WHERE work_id = ? ORDER BY position', workId)
      .map((row) => text(row.workspace_id))

  const taskIdsOf = (questionNumber: number): string[] =>
    all(
      `SELECT t.id FROM question_tasks q JOIN tasks t ON t.id = q.task_id
       WHERE q.question_number = ? ORDER BY t.number`,
      questionNumber,
    ).map((row) => text(row.id))

  const question = (row: Row): WorkQuestion => toQuestion(row, taskIdsOf(Number(row.number)))

  const reader = {
    requireWork(workId: string): Work {
      const row = typeof workId === 'string' ? one('SELECT * FROM works WHERE id = ?', workId) : undefined
      if (!row) throw new WorkError(`Unknown work: ${workId}`)
      return toWork(row, workspacesOf(workId))
    },

    requireTask(taskId: string): WorkTask {
      const row = typeof taskId === 'string' ? one('SELECT * FROM tasks WHERE id = ?', taskId) : undefined
      if (!row) throw new WorkError(`Unknown task: ${taskId}`)
      return toTask(row)
    },

    requireQuestion(questionId: string): WorkQuestion {
      const match = typeof questionId === 'string' ? /^P([1-9]\d{0,14})$/.exec(questionId.trim()) : null
      const row = match ? one('SELECT * FROM questions WHERE number = ?', Number(match[1])) : undefined
      if (!row) throw new WorkError(`Unknown question: ${questionId}. Use an id such as P1.`)
      return question(row)
    },

    findDecision(decisionId: string): WorkDecision | null {
      const row = typeof decisionId === 'string' ? one('SELECT * FROM decisions WHERE id = ?', decisionId) : undefined
      return row ? toDecision(row) : null
    },

    requireDecision(decisionId: string): WorkDecision {
      const decision = reader.findDecision(decisionId)
      if (!decision) throw new WorkError(`Unknown decision: ${decisionId}`)
      return decision
    },

    findNotDone(notDoneId: string): WorkNotDone | null {
      const row = typeof notDoneId === 'string' ? one('SELECT * FROM not_done WHERE id = ?', notDoneId) : undefined
      return row ? toNotDone(row) : null
    },

    /** Ids of the decisions and left undone entries that begin like this. */
    entryIdsStartingWith(prefix: string): string[] {
      return all(
        `SELECT id FROM decisions WHERE substr(id, 1, ?) = ?
         UNION ALL SELECT id FROM not_done WHERE substr(id, 1, ?) = ?`,
        prefix.length, prefix, prefix.length, prefix,
      ).map((row) => text(row.id))
    },

    /** The work that takes up a pending entry, if any. */
    include(entryId: string): WorkInclude | null {
      const row = typeof entryId === 'string' ? one('SELECT * FROM work_includes WHERE entry_id = ?', entryId) : undefined
      return row ? toInclude(row) : null
    },

    includesOf(workId: string): WorkInclude[] {
      return all('SELECT * FROM work_includes WHERE work_id = ? ORDER BY rowid', workId).map(toInclude)
    },

    nextTaskNumber(workId: string): number {
      return Number(one('SELECT next_task_number FROM works WHERE id = ?', workId)!.next_task_number)
    },

    tasksOf(workId: string): WorkTask[] {
      return all('SELECT * FROM tasks WHERE work_id = ? ORDER BY number', workId).map(toTask)
    },

    questionsOf(workId: string): WorkQuestion[] {
      return all('SELECT * FROM questions WHERE work_id = ? ORDER BY number', workId).map(question)
    },

    session(workspaceId: string, tileId: string): WorkSession | null {
      const row = one('SELECT * FROM sessions WHERE workspace_id = ? AND tile_id = ?', workspaceId, tileId)
      return row ? toSession(row) : null
    },

    /**
     * Most recently registered session of a task, optionally of one stage. With a stage it is one of that environment,
     * or one without environment when none is given.
     */
    lastTaskSession(taskId: string, stage?: WorkStage, environmentId?: string): WorkSession | null {
      const row = stage
        ? database.prepare(
          'SELECT * FROM sessions WHERE task_id = ? AND stage = ? AND environment_id IS ? ORDER BY seq DESC LIMIT 1',
        ).get(taskId, stage, environmentId ?? null)
        : one('SELECT * FROM sessions WHERE task_id = ? ORDER BY seq DESC LIMIT 1', taskId)
      return row ? toSession(row) : null
    },

    lastDesignSession(workId: string): WorkSession | null {
      const row = one(
        "SELECT * FROM sessions WHERE work_id = ? AND stage = 'design' ORDER BY seq DESC LIMIT 1",
        workId,
      )
      return row ? toSession(row) : null
    },

    pendingMessages(): WorkMessage[] {
      return all(
        `SELECT m.* FROM messages m JOIN works w ON w.id = m.work_id
         WHERE m.delivered_at IS NULL AND m.discarded_at IS NULL AND w.phase NOT IN ('done', 'discarded') ORDER BY m.seq`,
      ).map(toMessage)
    },

    events(workId: string, limit: number): WorkEvent[] {
      return all('SELECT * FROM events WHERE work_id = ? ORDER BY id DESC LIMIT ?', workId, limit).map(toEvent)
    },

    snapshot(): WorkSnapshot {
      return {
        works: all('SELECT * FROM works ORDER BY created_at, rowid')
          .map((row) => toWork(row, workspacesOf(text(row.id)))),
        tasks: all(
          `SELECT t.* FROM tasks t JOIN works w ON w.id = t.work_id
           ORDER BY w.created_at, w.rowid, t.number`,
        ).map(toTask),
        questions: all('SELECT * FROM questions ORDER BY number').map(question),
        decisions: all('SELECT * FROM decisions ORDER BY created_at, rowid').map(toDecision),
        notDone: all('SELECT * FROM not_done ORDER BY created_at, rowid').map(toNotDone),
        includes: all('SELECT * FROM work_includes ORDER BY rowid').map(toInclude),
        sessions: all('SELECT * FROM sessions ORDER BY seq').map(toSession),
        // WorkMessage cannot say "discarded", so those rows stay out instead of looking pending.
        messages: all('SELECT * FROM messages WHERE discarded_at IS NULL ORDER BY seq').map(toMessage),
      }
    },

    /**
     * One target per session that waits for a question: the latest session of the asker's task, stage and
     * environment, or of the design. The asker itself stands in when none is registered.
     */
    answerTargets(workId: string, questionNumber: number): MessageTarget[] {
      const targets = new Map<string, MessageTarget>()
      for (const row of all('SELECT * FROM question_sessions WHERE question_number = ? ORDER BY rowid', questionNumber)) {
        const asker: MessageTarget = {
          workspaceId: text(row.workspace_id),
          tileId: text(row.tile_id),
          ...(row.task_id === null ? {} : { taskId: text(row.task_id) }),
          stage: text(row.stage) as WorkStage,
          ...(row.environment_id === null ? {} : { environmentId: text(row.environment_id) }),
        }
        if (asker.taskId !== undefined && reader.requireTask(asker.taskId).stage === 'discarded') continue
        const latest = asker.taskId !== undefined
          ? reader.lastTaskSession(asker.taskId, asker.stage, asker.environmentId)
          : asker.stage === 'design' ? reader.lastDesignSession(workId) : null
        const target = latest ?? asker
        targets.set(JSON.stringify([target.workspaceId, target.tileId]), target)
      }
      return [...targets.values()]
    },
  }
  return reader
}

export type MessageTarget = Pick<WorkSession, 'workspaceId' | 'tileId' | 'taskId' | 'stage' | 'environmentId'>

/** Write side of the store. Callers own the transaction. */
export function createWorkWriter(
  database: DatabaseSync,
  read: ReturnType<typeof createWorkReader>,
  timestamp: () => string,
) {
  let eventCount = 0
  const run = (sql: string, ...params: Array<string | number | null>) => database.prepare(sql).run(...params)

  function addEvent(workId: string, type: string, author: WorkAuthor, detail: string, taskId?: string): void {
    run(
      'INSERT INTO events (work_id, task_id, type, author, detail, at) VALUES (?, ?, ?, ?, ?, ?)',
      workId, taskId ?? null, type, author, detail, timestamp(),
    )
    eventCount += 1
  }

  function saveWorkspaces(workId: string, workspaceIds: readonly string[]): void {
    run('DELETE FROM work_workspaces WHERE work_id = ?', workId)
    workspaceIds.forEach((workspaceId, position) => {
      run('INSERT INTO work_workspaces (work_id, workspace_id, position) VALUES (?, ?, ?)', workId, workspaceId, position)
    })
  }

  function saveWork(work: Work): Work {
    run(
      `UPDATE works SET title = ?, objective = ?, images = ?, criteria = ?, environments = ?, bots = ?, phase = ?,
       design = ?, discard_reason = ?, updated_at = ? WHERE id = ?`,
      work.title, work.objective, JSON.stringify(work.images ?? []), JSON.stringify(work.criteria),
      JSON.stringify(work.environmentIds ?? []), JSON.stringify(work.bots ?? {}), work.phase,
      JSON.stringify(work.design), work.discardReason ?? null, timestamp(), work.id,
    )
    saveWorkspaces(work.id, work.workspaceIds)
    return read.requireWork(work.id)
  }

  function saveTask(task: WorkTask): WorkTask {
    run(
      `UPDATE tasks SET stage = ?, evidence = ?, how_to_try = ?, trials = ?, report = ?, rounds = ?, failed_rounds = ?,
       updated_at = ? WHERE id = ?`,
      task.stage, JSON.stringify(task.evidence), task.howToTry ?? null,
      task.trials?.length ? JSON.stringify(task.trials) : null, task.report ? JSON.stringify(task.report) : null,
      JSON.stringify(task.rounds), task.failedRounds, timestamp(), task.id,
    )
    return read.requireTask(task.id)
  }

  function insertTask(
    work: Work,
    fields: Pick<WorkTask, 'workspaceId' | 'title' | 'description' | 'criteria' | 'dependsOn' | 'data'>,
    author: WorkAuthor = 'user',
  ): WorkTask {
    const number = read.nextTaskNumber(work.id)
    const id = `${work.key}-${number}`
    const at = timestamp()
    run('UPDATE works SET next_task_number = ? WHERE id = ?', number + 1, work.id)
    run(
      `INSERT INTO tasks (id, work_id, number, workspace_id, title, description, criteria, depends_on, stage,
       evidence, rounds, failed_rounds, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'implement', '[]', '[]', 0, ?, ?, ?)`,
      id, work.id, number, fields.workspaceId, fields.title, fields.description,
      JSON.stringify(fields.criteria), JSON.stringify(fields.dependsOn),
      fields.data?.length ? JSON.stringify(fields.data) : null, at, at,
    )
    addEvent(work.id, 'task-created', author, `${id} ${fields.title}`, id)
    return read.requireTask(id)
  }

  function insertDecision(
    decision: Omit<WorkDecision, 'id' | 'createdAt' | 'replacedBy' | 'pendingAt' | 'dismissedAt'> & { pending?: boolean },
  ): WorkDecision {
    const id = randomUUID()
    const at = timestamp()
    run(
      `INSERT INTO decisions (id, work_id, task_id, stage, what, why, if_wrong, author, state, created_at, pending_at,
       link_entry, link_relation, areas) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, decision.workId, decision.taskId ?? null, decision.stage, decision.what, decision.why,
      decision.ifWrong, decision.author, decision.state, at, decision.pending ? at : null,
      decision.link?.entryId ?? null, decision.link?.relation ?? null,
      decision.areas ? JSON.stringify(decision.areas) : null,
    )
    return read.requireDecision(id)
  }

  /** What the user leaves out is born dismissed: there is nothing left to decide about it. */
  function insertNotDone(entry: Omit<WorkNotDone, 'id' | 'createdAt' | 'dismissedAt'>): WorkNotDone {
    const id = randomUUID()
    const createdAt = timestamp()
    const dismissedAt = entry.author === 'user' ? createdAt : null
    run(
      `INSERT INTO not_done (id, work_id, task_id, stage, what, reason, resume_when, author, created_at, dismissed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, entry.workId, entry.taskId ?? null, entry.stage, entry.what, entry.reason, entry.resumeWhen,
      entry.author, createdAt, dismissedAt,
    )
    addEvent(entry.workId, 'not-done-added', entry.author, entry.what, entry.taskId)
    return { id, ...entry, createdAt, ...(dismissedAt === null ? {} : { dismissedAt }) }
  }

  function queueMessage(workId: string, target: MessageTarget | null, text: string, questionNumber?: number): void {
    if (!target) return
    run(
      `INSERT INTO messages (id, workspace_id, tile_id, work_id, task_id, stage, environment_id, question_number, text,
       created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(), target.workspaceId, target.tileId, workId, target.taskId ?? null, target.stage,
      target.environmentId ?? null, questionNumber ?? null, text, timestamp(),
    )
  }

  /** Drops what was not delivered yet, for one task or for the whole work. */
  function discardMessages(workId: string, taskId?: string): void {
    const sql = 'UPDATE messages SET discarded_at = ? WHERE delivered_at IS NULL AND discarded_at IS NULL AND work_id = ?'
    if (taskId === undefined) run(sql, timestamp(), workId)
    else run(`${sql} AND task_id = ?`, timestamp(), workId, taskId)
  }

  /** Hands what earlier sessions of the same task, stage and environment, or of the design, are still owed to a new one. */
  function moveMessages(session: MessageTarget, workId: string): void {
    const pending = 'delivered_at IS NULL AND discarded_at IS NULL AND work_id = ? AND stage = ? AND task_id IS ?'
      + ' AND environment_id IS ?'
    const scope = [workId, session.stage, session.taskId ?? null, session.environmentId ?? null]
    run(`UPDATE messages SET workspace_id = ?, tile_id = ? WHERE ${pending}`, session.workspaceId, session.tileId, ...scope)
    // Two earlier sessions may have been owed the same answer.
    run(
      `UPDATE messages SET discarded_at = ? WHERE ${pending} AND question_number IS NOT NULL AND seq NOT IN (
         SELECT MIN(seq) FROM messages WHERE ${pending} GROUP BY workspace_id, tile_id, question_number
       )`,
      timestamp(), ...scope, ...scope,
    )
  }

  function rememberAsker(questionNumber: number, session: MessageTarget): void {
    run(
      `INSERT OR REPLACE INTO question_sessions (question_number, workspace_id, tile_id, task_id, stage, environment_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      questionNumber, session.workspaceId, session.tileId, session.taskId ?? null, session.stage,
      session.environmentId ?? null,
    )
    if (session.taskId !== undefined) {
      run('INSERT OR IGNORE INTO question_tasks (question_number, task_id) VALUES (?, ?)', questionNumber, session.taskId)
    }
  }

  return {
    run,
    addEvent,
    rememberAsker,
    saveWorkspaces,
    saveWork,
    saveTask,
    insertTask,
    insertDecision,
    insertNotDone,
    queueMessage,
    discardMessages,
    moveMessages,
    /** Events added so far; a change that added none notifies nobody. */
    eventCount: (): number => eventCount,
  }
}
