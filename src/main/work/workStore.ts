import { randomUUID } from 'node:crypto'
import { BOT_NAME_MAX_LENGTH, isValidBotId } from '@shared/bots'
import { isEnvironmentId } from '@shared/environments'
import { AGENT_PROVIDERS } from '@shared/types'
import {
  decisionFollowUp,
  isTaskFinished,
  isTaskStopped,
  nextTaskStage,
  openQuestionsOf,
  WORK_LIMITS,
  workStageOf,
  type Work,
  type WorkAuthor,
  type WorkDecision,
  type WorkDecisionInput,
  type WorkDecisionLink,
  type WorkDesign,
  type WorkInclude,
  type WorkNotDone,
  type WorkReport,
  type WorkSession,
  type WorkStage,
  type WorkTask,
  type WorkTaskRound,
} from '@shared/work'
import { earlierEntries } from '@shared/workEarlier'
import {
  pruneWorkImages,
  readWorkImage,
  removeCopiedImages,
  storeWorkImages,
  type WorkImageFolders,
} from './workImages'
import {
  findingLines,
  REPORT_OUTCOMES,
  SHORT_ID_LENGTH,
  TRIAL_OUTCOMES,
  trialLine,
  WorkError,
  type WorkStore,
} from './workStoreContract'
import {
  areaList,
  criteriaList,
  decisionFields,
  designTasks,
  environmentList,
  evidenceList,
  isActive,
  keyBase,
  list,
  missingWorkspaceList,
  optionalText,
  record,
  requireActive,
  requiredText,
  requireNotDiscarded,
  requirePhase,
  requireSessionStage,
  stageBots,
  textList,
  workspaceList,
} from './workStoreInput'
import { createWorkReader, createWorkWriter } from './workStoreRows'
import { openWorkDatabase } from './workStoreSchema'

export interface WorkStoreOptions {
  databasePath: string
  /** Where works keep their images; without it, none can be attached. */
  images?: WorkImageFolders
  now?: () => Date
}

export function createWorkStore(
  { databasePath, images: imageFolders, now = () => new Date() }: WorkStoreOptions,
): WorkStore {
  const database = openWorkDatabase(databasePath)
  const read = createWorkReader(database)
  const listeners = new Set<() => void>()

  const timestamp = (): string => now().toISOString()
  const write = createWorkWriter(database, read, timestamp)
  const { run, addEvent, saveWorkspaces, saveWork, saveTask, insertTask, insertDecision, insertNotDone, queueMessage, discardMessages, moveMessages, rememberAsker } = write

  function mutate<T>(action: () => T): T {
    database.exec('BEGIN IMMEDIATE')
    const before = write.eventCount()
    let result: T
    try {
      result = action()
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
    // Calls that had nothing to change record no event and stay silent.
    if (write.eventCount() !== before) {
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch (error) {
          console.error('Work store listener failed', error)
        }
      }
    }
    return result
  }

  function attachImages(workId: string, value: unknown, copied: string[]) {
    if (imageFolders) return storeWorkImages(imageFolders, workId, value, copied)
    if (Array.isArray(value) && value.length === 0) return []
    throw new WorkError('This registry has no folder to keep images.')
  }

  /** `mutate` for a change that may copy images: the files follow the outcome of the transaction. */
  function mutateWithImages(action: (copied: string[]) => Work): Work {
    const copied: string[] = []
    let work: Work
    try {
      work = mutate(() => action(copied))
    } catch (error) {
      removeCopiedImages(copied)
      throw error
    }
    if (imageFolders) pruneWorkImages(imageFolders, work.id, work.images ?? [])
    return work
  }

  function queueFailure(task: WorkTask): void {
    const round = [...task.rounds].reverse().find((candidate) => !candidate.passed)
    if (!round) return
    const trials = round.trials ?? []
    const findings = findingLines(round.report)
    const parts = [
      `Yira: ${task.id} did not pass the ${round.stage}.`,
      ...(round.note ? [round.note] : []),
      ...(trials.length > 0
        ? [`Results by environment:\n${trials.map((trial) => `- ${trialLine(trial)}`).join('\n')}`]
        : []),
      ...(findings.length > 0 ? [`From the report:\n${findings.map((line) => `- ${line}`).join('\n')}`] : []),
      trials.length > 0
        ? 'Make one fix that works for all these environments and submit the task again with task_submit.'
        : 'Fix it and submit the task again with task_submit.',
    ]
    queueMessage(task.workId, read.lastTaskSession(task.id, 'implement'), parts.join('\n\n'))
  }

  /** Records the round of a test or a review and moves the task on, or back to implement. */
  function closeRound(work: Work, task: WorkTask, round: WorkTaskRound, author: WorkAuthor): WorkTask {
    task.rounds.push(round)
    delete task.trials
    delete task.report
    if (round.passed) {
      task.stage = nextTaskStage(round.stage, work.flow)
      task.failedRounds = 0
    } else {
      task.stage = 'implement'
      task.failedRounds += 1
      task.evidence = []
      delete task.howToTry
      // A stopped task hears about it only when the user resumes it.
      if (!isTaskStopped(task)) queueFailure(task)
    }
    addEvent(work.id, round.passed ? 'task-passed' : 'task-failed', author, `${task.id} ${round.stage}`, task.id)
    return saveTask(task)
  }

  /** Work and task behind an agent session, checked against the current state. */
  function sessionContext(session: WorkSession): { work: Work; task?: WorkTask } {
    const work = requireActive(read.requireWork(session.workId))
    if (session.taskId === undefined) return { work }
    const task = read.requireTask(session.taskId)
    if (task.workId !== work.id) throw new WorkError(`The task ${task.id} does not belong to the work ${work.key}.`)
    return { work, task }
  }

  const openDesignQuestions = (workId: string): string[] =>
    read.questionsOf(workId)
      .filter((question) => question.stage === 'design' && question.answer === undefined)
      .map((question) => question.id)

  const questionNumberOf = (questionId: string): number => Number(questionId.slice(1))

  /** The decision or the left undone entry behind a pending id. */
  function requireEntry(entryId: string): WorkDecision | WorkNotDone {
    const entry = read.findDecision(entryId) ?? read.findNotDone(entryId)
    if (!entry) throw new WorkError(`Unknown pending item: ${entryId}`)
    return entry
  }

  /** The whole id behind an abbreviated one, such as decisions_search shows. */
  function fullEntryId(entryId: string): string {
    if (entryId.length < SHORT_ID_LENGTH || read.findDecision(entryId) || read.findNotDone(entryId)) return entryId
    const matches = read.entryIdsStartingWith(entryId)
    if (matches.length > 1) {
      throw new WorkError(`Several entries start with ${entryId}. Use one of these ids: ${matches.join(', ')}.`)
    }
    return matches[0] ?? entryId
  }

  function setDismissed(entryId: string, dismissed: boolean): void {
    const entry = requireEntry(entryId)
    const isDecision = 'state' in entry
    if (isDecision && entry.pendingAt === undefined) throw new WorkError(`The decision “${entry.what}” is not pending.`)
    if ((entry.dismissedAt !== undefined) === dismissed) return
    const include = dismissed ? read.include(entry.id) : null
    if (include) {
      throw new WorkError(`“${entry.what}” is in the work “${read.requireWork(include.workId).title}”.`)
    }
    run(
      `UPDATE ${isDecision ? 'decisions' : 'not_done'} SET dismissed_at = ? WHERE id = ?`,
      dismissed ? timestamp() : null, entry.id,
    )
    const type = `${isDecision ? 'decision' : 'not-done'}-${dismissed ? 'dismissed' : 'restored'}`
    addEvent(entry.workId, type, 'user', entry.what, entry.taskId)
  }

  function includeEntry(work: Work, entryId: string): void {
    const entry = requireEntry(entryId)
    const decision = 'state' in entry ? entry : undefined
    if (decision?.state === 'replaced') throw new WorkError(`The decision “${decision.what}” was already replaced.`)
    if (decision?.state === 'to-review') {
      throw new WorkError(`The decision “${decision.what}” is still to review. Agree with it or change it first.`)
    }
    const include = read.include(entry.id)
    if (include && include.workId !== work.id) {
      throw new WorkError(`“${entry.what}” is already in the work “${read.requireWork(include.workId).title}”.`)
    }
    if (include) return
    if (entry.dismissedAt !== undefined) throw new WorkError(`“${entry.what}” was dismissed. Restore it first.`)
    if (decision && decision.pendingAt === undefined) {
      throw new WorkError(`The decision “${decision.what}” is not pending.`)
    }
    run('INSERT INTO work_includes (entry_id, work_id) VALUES (?, ?)', entry.id, work.id)
    addEvent(work.id, 'pending-included', 'user', entry.what)
  }

  /** Runs inside the caller's transaction and returns the listed ids. */
  function includeEntries(work: Work, pending: unknown): string[] {
    const ids = textList(pending, 'pending', WORK_LIMITS.pendingPerWork)
    if (new Set(ids).size !== ids.length) throw new WorkError('A pending item is listed twice.')
    for (const id of ids) includeEntry(work, id)
    return ids
  }

  function release(include: WorkInclude): void {
    run('DELETE FROM work_includes WHERE entry_id = ?', include.entryId)
    addEvent(include.workId, 'pending-released', 'user', requireEntry(include.entryId).what)
  }

  /** Records the user's decision in place of `previous`. Runs inside the caller's transaction. */
  function replace(previous: WorkDecision, input: WorkDecisionInput): WorkDecision {
    if (previous.state === 'replaced') throw new WorkError('The decision was already replaced.')
    const work = read.requireWork(previous.workId)
    const include = read.include(previous.id)
    // A work that still has to apply the previous decision takes up the new one instead.
    const carried = include !== null && include.doneAt === undefined && isActive(read.requireWork(include.workId))
    const followUp = decisionFollowUp({ works: [work], tasks: read.tasksOf(work.id) }, previous)
    const decision = insertDecision({
      workId: previous.workId,
      ...(previous.taskId === undefined ? {} : { taskId: previous.taskId }),
      stage: previous.stage,
      ...decisionFields(input, 'user'),
      areas: previous.areas ?? [],
      author: 'user',
      state: 'accepted',
      pending: carried || followUp?.suggested === true,
    })
    run("UPDATE decisions SET state = 'replaced', replaced_by = ? WHERE id = ?", decision.id, previous.id)
    if (carried) {
      run('UPDATE work_includes SET entry_id = ?, reported_by = NULL WHERE entry_id = ?', decision.id, previous.id)
    }

    const change = `Before: ${previous.what}\nNow: ${decision.what}\nWhy: ${decision.why}`
    if (carried) {
      // The session that took it has nothing to do any more: the ones of the work that has it do.
      const holder = read.requireWork(include.workId)
      const targets = holder.phase === 'design'
        ? [read.lastDesignSession(holder.id)]
        : read.tasksOf(holder.id)
          .filter((task) => task.stage === 'implement')
          .map((task) => read.lastTaskSession(task.id, 'implement'))
      for (const target of targets) {
        queueMessage(
          holder.id,
          target,
          `Yira: the user changed a pending item of this work.\n\n${change}\nNew id: ${decision.id}\n\nFollow the new one if your task does it.`,
        )
      }
    } else if (isActive(work)) {
      let target: WorkSession | null = null
      if (previous.taskId !== undefined) {
        if (!isTaskFinished(read.requireTask(previous.taskId))) target = read.lastTaskSession(previous.taskId)
      } else if (previous.stage === 'design') {
        target = read.lastDesignSession(previous.workId)
      }
      queueMessage(work.id, target, `Yira: the user replaced a decision.\n\n${change}\n\nApply the new decision to your work.`)
    }
    addEvent(previous.workId, 'decision-replaced', 'user', decision.what, previous.taskId)
    return decision
  }

  /** A link of an agent, checked against what other works settled for this one. */
  function requireLink(work: Work, value: unknown): WorkDecisionLink {
    const fields = record(value, 'link')
    const reference = requiredText(fields.entryId, 'link.entryId')
    const { relation } = fields
    if (relation !== 'follows' && relation !== 'against') {
      throw new WorkError("link.relation must be 'follows' or 'against'.")
    }
    const entryId = fullEntryId(reference)
    const decision = read.findDecision(entryId)
    if (decision?.state === 'replaced') {
      throw new WorkError(`The decision “${decision.what}” was already replaced. Search again with decisions_search.`)
    }
    const notDone = decision ? null : read.findNotDone(entryId)
    const entry = decision ?? notDone
    const include = read.include(entryId)
    // Only what the rule reads about this entry, instead of the whole snapshot.
    const earlier = entry ? earlierEntries({
      works: [read.requireWork(entry.workId)],
      tasks: entry.taskId === undefined ? [] : [read.requireTask(entry.taskId)],
      decisions: decision ? [decision] : [],
      notDone: notDone ? [notDone] : [],
      includes: include ? [include] : [],
    }, work) : []
    if (earlier.length === 0) {
      throw new WorkError(`${entryId} is not something other works settled here. Use an id from decisions_search.`)
    }
    return { entryId, relation }
  }

  /** The earlier decision an accepted one can take the place of. */
  function requireContradicted(decision: WorkDecision): WorkDecision {
    if (decision.link?.relation !== 'against') {
      throw new WorkError('The decision does not go against an earlier one: there is nothing to replace.')
    }
    const earlier = read.findDecision(decision.link.entryId)
    if (!earlier) throw new WorkError('The decision goes against something left out: there is no decision to replace.')
    if (earlier.state === 'replaced') {
      throw new WorkError(`The earlier decision “${earlier.what}” was already replaced.`)
    }
    return earlier
  }

  return {
    snapshot: () => read.snapshot(),

    events(workId, limit) {
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
        throw new WorkError('limit must be a positive whole number.')
      }
      return read.events(workId, limit ?? -1)
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    close() {
      listeners.clear()
      database.close()
    },

    createWork: (input) => mutateWithImages((copied) => {
      const title = requiredText(input.title, 'title', WORK_LIMITS.title)
      const objective = requiredText(input.objective, 'objective')
      const criteria = textList(input.criteria, 'criteria')
      const workspaceIds = workspaceList(input.workspaceIds)
      const environmentIds = input.environmentIds === undefined ? [] : environmentList(input.environmentIds)
      const bots = input.bots === undefined ? {} : stageBots(input.bots)
      if (input.flow !== 'full' && input.flow !== 'short') throw new WorkError("flow must be 'full' or 'short'.")

      const base = keyBase(title)
      let key = base
      for (let suffix = 2; database.prepare('SELECT 1 FROM works WHERE work_key = ?').get(key); suffix += 1) {
        key = `${base}${suffix}`
      }

      const id = randomUUID()
      const images = input.images === undefined ? [] : attachImages(id, input.images, copied)
      const at = timestamp()
      const design: WorkDesign = { status: 'pending', summary: '', contract: '', tasks: [], missingWorkspaces: [] }
      run(
        `INSERT INTO works (id, work_key, title, objective, images, criteria, environments, bots, flow, phase, design,
         created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'define', ?, ?, ?)`,
        id, key, title, objective, JSON.stringify(images), JSON.stringify(criteria), JSON.stringify(environmentIds),
        JSON.stringify(bots), input.flow, JSON.stringify(design), at, at,
      )
      saveWorkspaces(id, workspaceIds)
      addEvent(id, 'work-created', 'user', `${key} ${title}`)
      const work = read.requireWork(id)
      if (input.pending !== undefined) includeEntries(work, input.pending)
      return work
    }),

    updateWork: (workId, patch) => mutateWithImages((copied) => {
      const work = requireActive(read.requireWork(workId))
      const changesDefinition = patch.title !== undefined || patch.objective !== undefined
        || patch.images !== undefined || patch.criteria !== undefined
      if (changesDefinition && work.phase !== 'define' && work.phase !== 'design') {
        throw new WorkError('Title, objective, images and criteria can only change while defining or designing the work.')
      }
      if (patch.title !== undefined) work.title = requiredText(patch.title, 'title', WORK_LIMITS.title)
      if (patch.objective !== undefined) work.objective = requiredText(patch.objective, 'objective')
      if (patch.images !== undefined) work.images = attachImages(work.id, patch.images, copied)
      if (patch.criteria !== undefined) {
        work.criteria = work.phase === 'define' ? textList(patch.criteria, 'criteria') : criteriaList(patch.criteria)
      }
      if (patch.workspaceIds !== undefined) {
        const workspaceIds = workspaceList(patch.workspaceIds)
        const tasks = read.tasksOf(work.id)
        for (const removed of work.workspaceIds.filter((id) => !workspaceIds.includes(id))) {
          const used = tasks.some((task) => task.workspaceId === removed)
            || work.design.tasks.some((task) => task.workspaceId === removed)
          if (used) throw new WorkError(`Cannot remove the workspace ${removed}: it has tasks.`)
        }
        work.workspaceIds = workspaceIds
      }
      if (patch.environmentIds !== undefined) work.environmentIds = environmentList(patch.environmentIds)
      if (patch.bots !== undefined) work.bots = stageBots(patch.bots)
      if (patch.pending !== undefined) {
        if (work.phase !== 'define') {
          throw new WorkError('Pending items can only be replaced while defining the work. Use includePending to add more.')
        }
        const kept = new Set(includeEntries(work, patch.pending))
        for (const include of read.includesOf(work.id)) {
          if (!kept.has(include.entryId)) release(include)
        }
      }
      addEvent(work.id, 'work-updated', 'user', Object.keys(patch).join(', '))
      return saveWork(work)
    }),

    async readImage(workId, number) {
      const image = read.requireWork(workId).images?.find((candidate) => candidate.number === number)
      if (!image) throw new WorkError(`This work has no [Image #${number}].`)
      return readWorkImage(image)
    },

    startWork: (workId) => mutate(() => {
      const work = requirePhase(read.requireWork(workId), 'define', 'start the work')
      if (work.criteria.length === 0) throw new WorkError('Add at least one acceptance criterion before starting.')
      if (work.flow === 'full') {
        work.phase = 'design'
      } else {
        work.phase = 'tasks'
        for (const workspaceId of work.workspaceIds) {
          insertTask(work, {
            workspaceId,
            title: work.title,
            description: work.objective,
            criteria: work.criteria,
            dependsOn: [],
          })
        }
      }
      addEvent(work.id, 'work-started', 'user', work.flow)
      return saveWork(work)
    }),

    resolveMissingWorkspace: (workId, workspaceId, resolution) => mutate(() => {
      const work = requirePhase(read.requireWork(workId), 'design', 'resolve a missing workspace')
      if (resolution !== 'added' && resolution !== 'left-out') {
        throw new WorkError("resolution must be 'added' or 'left-out'.")
      }
      const missing = work.design.missingWorkspaces.find((candidate) => candidate.workspaceId === workspaceId)
      if (!missing) throw new WorkError(`The design did not ask for the workspace ${workspaceId}.`)
      if (missing.resolution) throw new WorkError(`The workspace ${workspaceId} is already resolved.`)
      missing.resolution = resolution
      if (resolution === 'added' && !work.workspaceIds.includes(workspaceId)) {
        work.workspaceIds = workspaceList([...work.workspaceIds, workspaceId])
      }
      const what = resolution === 'added'
        ? `Add the workspace ${workspaceId} to the work`
        : `Leave the workspace ${workspaceId} out of the work`
      insertDecision({
        workId: work.id, stage: 'design', what, why: missing.reason, ifWrong: '', author: 'user', state: 'accepted',
      })
      addEvent(work.id, 'workspace-resolved', 'user', what)
      return saveWork(work)
    }),

    approveDesign: (workId) => mutate(() => {
      const work = requirePhase(read.requireWork(workId), 'design', 'approve the design')
      if (work.design.status !== 'submitted') throw new WorkError('There is no submitted design to approve.')
      const open = openDesignQuestions(work.id)
      if (open.length > 0) throw new WorkError(`Answer ${open.join(', ')} before approving the design.`)
      if (work.design.missingWorkspaces.some((missing) => !missing.resolution)) {
        throw new WorkError('Resolve the missing workspaces before approving the design.')
      }
      const outside = work.design.tasks.find((task) => !work.workspaceIds.includes(task.workspaceId))
      if (outside) {
        throw new WorkError(
          `The design has tasks in the workspace ${outside.workspaceId}, which was left out. Request design changes.`,
        )
      }
      // Ids are consecutive, so dependencies can be translated before the tasks exist.
      const first = read.nextTaskNumber(work.id)
      for (const task of work.design.tasks) {
        insertTask(work, {
          workspaceId: task.workspaceId,
          title: task.title,
          description: task.description,
          criteria: task.criteria,
          dependsOn: task.dependsOn.map((number) => `${work.key}-${first + number - 1}`),
          ...(task.data ? { data: task.data } : {}),
        })
      }
      work.phase = 'tasks'
      work.design.status = 'approved'
      work.design.approvedAt = timestamp()
      run(
        "UPDATE decisions SET state = 'accepted' WHERE work_id = ? AND stage = 'design' AND state = 'to-review'",
        work.id,
      )
      addEvent(work.id, 'design-approved', 'user', `${work.design.tasks.length} tasks`)
      return saveWork(work)
    }),

    requestDesignChanges: (workId, feedback) => mutate(() => {
      const work = requirePhase(read.requireWork(workId), 'design', 'request design changes')
      if (work.design.status !== 'submitted') throw new WorkError('There is no submitted design to change.')
      work.design.status = 'changes-requested'
      work.design.feedback = requiredText(feedback, 'feedback')
      queueMessage(
        work.id,
        read.lastDesignSession(work.id),
        `Yira: the user asked for changes to the design of ${work.key}.\n\n${work.design.feedback}\n\nUpdate the design and submit it again.`,
      )
      addEvent(work.id, 'design-changes-requested', 'user', work.design.feedback)
      return saveWork(work)
    }),

    createTask: (input) => mutate(() => {
      const work = requirePhase(read.requireWork(input.workId), 'tasks', 'create a task')
      const workspaceId = requiredText(input.workspaceId, 'workspaceId')
      if (!work.workspaceIds.includes(workspaceId)) {
        throw new WorkError(`The workspace ${workspaceId} is not part of the work.`)
      }
      const dependsOn = [...new Set(textList(input.dependsOn, 'dependsOn'))]
      const tasks = read.tasksOf(work.id)
      for (const id of dependsOn) {
        const dependency = tasks.find((task) => task.id === id)
        if (!dependency) throw new WorkError(`The work ${work.key} has no task ${id} to depend on.`)
        if (dependency.stage === 'discarded') throw new WorkError(`The task ${id} was discarded.`)
      }
      const task = insertTask(work, {
        workspaceId,
        title: requiredText(input.title, 'title', WORK_LIMITS.title),
        description: optionalText(input.description, 'description', WORK_LIMITS.longText),
        criteria: criteriaList(input.criteria),
        dependsOn,
      })
      saveWork(work)
      return task
    }),

    recordTaskResult: (taskId, result) => mutate(() => {
      const task = read.requireTask(taskId)
      const work = requireActive(read.requireWork(task.workId))
      const stage = task.stage
      if (stage !== 'test' && stage !== 'review') {
        throw new WorkError(`The task ${task.id} is in ${stage}, not waiting for a test or review.`)
      }
      if (typeof result?.passed !== 'boolean') throw new WorkError('passed must be true or false.')
      const trials = stage === 'test' ? task.trials : undefined
      // A failed trial already says why the task goes back.
      const explained = result.passed || trials?.some((trial) => trial.outcome === 'failed')
      const note = explained ? optionalText(result.note, 'note') : requiredText(result.note, 'note')
      const { report } = task
      return closeRound(work, task, {
        stage,
        passed: result.passed,
        note,
        at: timestamp(),
        ...(trials ? { trials } : {}),
        ...(report ? { report } : {}),
      }, 'user')
    }),

    resumeTask: (taskId) => mutate(() => {
      const task = read.requireTask(taskId)
      requireActive(read.requireWork(task.workId))
      if (!isTaskStopped(task)) throw new WorkError(`The task ${task.id} is not stopped.`)
      task.failedRounds = 0
      queueFailure(task)
      addEvent(task.workId, 'task-resumed', 'user', task.id, task.id)
      return saveTask(task)
    }),

    discardTask: (taskId, reason, resumeWhen) => mutate(() => {
      const task = read.requireTask(taskId)
      const work = requireActive(read.requireWork(task.workId))
      if (isTaskFinished(task)) throw new WorkError(`The task ${task.id} is already ${task.stage}.`)
      insertNotDone({
        workId: work.id,
        taskId: task.id,
        stage: task.stage as WorkStage,
        what: `${task.id} ${task.title}`,
        reason: requiredText(reason, 'reason'),
        resumeWhen: requiredText(resumeWhen, 'resumeWhen'),
        author: 'user',
      })
      for (const question of openQuestionsOf(task.id, read.questionsOf(work.id))) {
        if (question.taskIds.length > 1) continue
        run(
          "UPDATE questions SET answer = 'Discarded', answered_at = ? WHERE number = ?",
          timestamp(), questionNumberOf(question.id),
        )
        addEvent(work.id, 'question-closed', 'user', question.id, task.id)
      }
      task.stage = 'discarded'
      run('UPDATE work_includes SET reported_by = NULL WHERE reported_by = ?', task.id)
      discardMessages(work.id, task.id)
      addEvent(work.id, 'task-discarded', 'user', task.id, task.id)
      return saveTask(task)
    }),

    answerQuestion: (questionId, answer) => mutate(() => {
      const question = read.requireQuestion(questionId)
      const work = requireActive(read.requireWork(question.workId))
      if (question.answer !== undefined) throw new WorkError(`The question ${question.id} is already answered.`)
      const reply = requiredText(answer, 'answer')
      const number = questionNumberOf(question.id)
      run('UPDATE questions SET answer = ?, answered_at = ? WHERE number = ?', reply, timestamp(), number)
      insertDecision({
        workId: work.id,
        ...(question.taskIds.length === 1 ? { taskId: question.taskIds[0] } : {}),
        stage: question.stage,
        what: `${question.text}\nAnswer: ${reply}`,
        why: '',
        ifWrong: '',
        areas: question.areas ?? [],
        author: 'user',
        state: 'accepted',
      })
      const message = `Yira: the user answered ${question.id}.\n\nQuestion: ${question.text}\nAnswer: ${reply}\n\n`
      const questions = read.questionsOf(work.id)
      for (const target of read.answerTargets(work.id, number)) {
        const open = target.taskId === undefined ? [] : openQuestionsOf(target.taskId, questions)
        const next = open.length > 0
          ? `Still without an answer: ${open.map(({ id }) => id).join(', ')}. Do not build what depends on them.`
          : 'Continue with the work that was waiting for it.'
        queueMessage(work.id, target, message + next, number)
      }
      addEvent(work.id, 'question-answered', 'user', `${question.id}: ${reply}`)
      return read.requireQuestion(question.id)
    }),

    recordUserDecision: (workId, input) => mutate(() => {
      const work = requireActive(read.requireWork(workId))
      const decision = insertDecision({
        workId: work.id,
        stage: workStageOf(work, read.tasksOf(work.id)),
        ...decisionFields(input, 'user'),
        areas: [],
        author: 'user',
        state: 'accepted',
      })
      addEvent(work.id, 'decision-recorded', 'user', decision.what)
      return decision
    }),

    acceptDecision: (decisionId, replaceEarlier = false) => mutate(() => {
      if (typeof replaceEarlier !== 'boolean') throw new WorkError('replaceEarlier must be true or false.')
      const decision = read.requireDecision(decisionId)
      if (decision.state !== 'to-review') throw new WorkError(`The decision is already ${decision.state}.`)
      const earlier = replaceEarlier ? requireContradicted(decision) : null
      run("UPDATE decisions SET state = 'accepted' WHERE id = ?", decision.id)
      addEvent(decision.workId, 'decision-accepted', 'user', decision.what, decision.taskId)
      if (earlier) replace(earlier, { what: decision.what, why: decision.why })
      return read.requireDecision(decision.id)
    }),

    replaceDecision: (decisionId, input) => mutate(() => replace(read.requireDecision(decisionId), input)),

    includePending: (workId, entryIds) => mutate(() => {
      const work = requireActive(read.requireWork(workId))
      const before = write.eventCount()
      includeEntries(work, entryIds)
      if (read.includesOf(work.id).length > WORK_LIMITS.pendingPerWork) {
        throw new WorkError(`A work can take up at most ${WORK_LIMITS.pendingPerWork} pending items.`)
      }
      return write.eventCount() === before ? work : saveWork(work)
    }),

    releasePending: (entryId) => mutate(() => {
      const include = read.include(entryId)
      if (!include) return
      const work = read.requireWork(include.workId)
      if (include.doneAt !== undefined || !isActive(work)) {
        throw new WorkError(`It was done in the work “${work.title}” and cannot be released.`)
      }
      release(include)
    }),

    dismissPending: (entryId) => mutate(() => setDismissed(entryId, true)),

    restorePending: (entryId) => mutate(() => setDismissed(entryId, false)),

    closeWork: (workId, donePending = []) => mutate(() => {
      const work = requirePhase(read.requireWork(workId), 'tasks', 'close the work')
      const tasks = read.tasksOf(work.id)
      if (tasks.length === 0) throw new WorkError('The work has no tasks to close.')
      const unfinished = tasks.filter((task) => !isTaskFinished(task))
      if (unfinished.length > 0) {
        throw new WorkError(`Finish or discard these tasks first: ${unfinished.map((task) => task.id).join(', ')}.`)
      }
      const open = read.questionsOf(work.id).filter((question) => question.answer === undefined)
      if (open.length > 0) {
        throw new WorkError(`Answer these questions first: ${open.map((question) => question.id).join(', ')}.`)
      }
      const done = new Set(textList(donePending, 'donePending', WORK_LIMITS.pendingPerWork))
      const includes = read.includesOf(work.id)
      const unknown = [...done].find((id) => !includes.some((include) => include.entryId === id))
      if (unknown !== undefined) {
        throw new WorkError(`The work ${work.key} does not take up the pending item ${unknown}.`)
      }
      for (const include of includes) {
        if (done.has(include.entryId)) {
          run('UPDATE work_includes SET done_at = ? WHERE entry_id = ?', timestamp(), include.entryId)
        } else release(include)
      }
      work.phase = 'done'
      discardMessages(work.id)
      addEvent(work.id, 'work-closed', 'user', work.key)
      return saveWork(work)
    }),

    discardWork: (workId, reason) => mutate(() => {
      const work = requireActive(read.requireWork(workId))
      work.discardReason = requiredText(reason, 'reason')
      work.phase = 'discarded'
      for (const include of read.includesOf(work.id)) {
        if (include.doneAt === undefined) release(include)
      }
      discardMessages(work.id)
      addEvent(work.id, 'work-discarded', 'user', work.discardReason)
      return saveWork(work)
    }),

    getSession(workspaceId, tileId) {
      const session = read.session(workspaceId, tileId)
      return session && isActive(read.requireWork(session.workId)) ? session : null
    },

    registerSession: (input) => mutate(() => {
      const tileId = requiredText(input.tileId, 'tileId')
      const workspaceId = requiredText(input.workspaceId, 'workspaceId')
      if (!AGENT_PROVIDERS.includes(input.provider)) throw new WorkError(`Unknown provider: ${input.provider}`)
      const work = requireActive(read.requireWork(input.workId))
      const { stage, taskId } = input

      const task = taskId === undefined ? undefined : read.requireTask(taskId)
      requireSessionStage(work, stage, workspaceId, task, read.tasksOf(work.id))
      const { environmentId } = input
      if (environmentId !== undefined) {
        if (stage !== 'test') throw new WorkError('Only a test session has an environment.')
        if (!isEnvironmentId(environmentId)) throw new WorkError(`Invalid environment id: ${environmentId}`)
      }
      const worktreeRoot = optionalText(input.worktreeRoot, 'worktreeRoot')
      const { botId } = input
      if (botId !== undefined && !isValidBotId(botId)) throw new WorkError(`Invalid bot id: ${botId}`)
      const botName = optionalText(input.botName, 'botName', BOT_NAME_MAX_LENGTH)

      run('DELETE FROM sessions WHERE workspace_id = ? AND tile_id = ?', workspaceId, tileId)
      run(
        `INSERT INTO sessions (workspace_id, tile_id, provider, bot_id, bot_name, work_id, task_id, stage, environment_id,
         worktree_root, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        workspaceId, tileId, input.provider, botId ?? null, botName || null, work.id, taskId ?? null, stage,
        environmentId ?? null, worktreeRoot || null, timestamp(),
      )
      moveMessages({ workspaceId, tileId, taskId, stage, environmentId }, work.id)
      addEvent(work.id, 'session-opened', 'user', stage, taskId)
      return read.session(workspaceId, tileId)!
    }),

    removeSession: (workspaceId, tileId) => mutate(() => {
      const session = read.session(workspaceId, tileId)
      if (!session) return
      run('DELETE FROM sessions WHERE workspace_id = ? AND tile_id = ?', workspaceId, tileId)
      addEvent(session.workId, 'session-removed', 'user', session.stage, session.taskId)
    }),

    pendingMessages: () => read.pendingMessages(),

    markMessageDelivered: (messageId) => mutate(() => {
      const row = database.prepare('SELECT work_id, task_id, delivered_at, discarded_at FROM messages WHERE id = ?')
        .get(messageId)
      if (!row) throw new WorkError(`Unknown message: ${messageId}`)
      if (row.delivered_at !== null || row.discarded_at !== null) return
      run('UPDATE messages SET delivered_at = ? WHERE id = ?', timestamp(), messageId)
      addEvent(
        String(row.work_id), 'message-delivered', 'user', messageId,
        row.task_id === null ? undefined : String(row.task_id),
      )
    }),

    addQuestion: (session, input) => mutate(() => {
      const { work, task } = sessionContext(session)
      requireNotDiscarded(task)
      const questionText = requiredText(input.text, 'text')
      const options = textList(input.options, 'options', WORK_LIMITS.options)
      const recommended = optionalText(input.recommended, 'recommended')
      if (recommended && !options.includes(recommended)) {
        throw new WorkError('recommended must be one of the options.')
      }
      const areas = areaList(input.areas)
      const result = run(
        `INSERT INTO questions (work_id, stage, text, context, options, recommended, areas, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        work.id, session.stage, questionText, optionalText(input.context, 'context', WORK_LIMITS.longText),
        JSON.stringify(options), recommended || null,
        areas ? JSON.stringify(areas) : null, timestamp(),
      )
      const number = Number(result.lastInsertRowid)
      rememberAsker(number, session)
      addEvent(work.id, 'question-asked', 'agent', `P${number}: ${questionText}`, session.taskId)
      return read.requireQuestion(`P${number}`)
    }),

    joinQuestion: (session, questionId) => mutate(() => {
      const { work, task } = sessionContext(session)
      requireNotDiscarded(task)
      const question = read.requireQuestion(questionId)
      if (question.workId !== work.id) throw new WorkError(`The question ${question.id} belongs to another work.`)
      if (question.answer !== undefined) {
        throw new WorkError(`The question ${question.id} is already answered: ${question.answer}`)
      }
      rememberAsker(questionNumberOf(question.id), session)
      addEvent(work.id, 'question-joined', 'agent', question.id, session.taskId)
      return read.requireQuestion(question.id)
    }),

    addDecision: (session, input) => mutate(() => {
      const { work } = sessionContext(session)
      const fields = decisionFields(input, 'agent')
      const areas = areaList(input.areas)
      const link = input.link === undefined ? undefined : requireLink(work, input.link)
      const decision = insertDecision({
        workId: work.id,
        ...(session.taskId === undefined ? {} : { taskId: session.taskId }),
        stage: session.stage,
        ...fields,
        ...(areas ? { areas } : {}),
        ...(link ? { link } : {}),
        author: 'agent',
        state: 'to-review',
      })
      addEvent(work.id, 'decision-added', 'agent', decision.what, session.taskId)
      return decision
    }),

    addNotDone: (session, input) => mutate(() => {
      const { work } = sessionContext(session)
      const fields = record(input, 'input')
      return insertNotDone({
        workId: work.id,
        ...(session.taskId === undefined ? {} : { taskId: session.taskId }),
        stage: session.stage,
        what: requiredText(fields.what, 'what'),
        reason: requiredText(fields.reason, 'reason'),
        resumeWhen: requiredText(fields.resumeWhen, 'resumeWhen'),
        author: 'agent',
      })
    }),

    submitDesign: (session, input) => mutate(() => {
      const { work } = sessionContext(session)
      if (session.stage !== 'design') throw new WorkError('Only a design session can submit the design.')
      requirePhase(work, 'design', 'submit the design')
      if (work.design.status === 'approved') throw new WorkError('The design is already approved.')
      const open = openDesignQuestions(work.id)
      if (open.length > 0) throw new WorkError(`Wait for the answer to ${open.join(', ')} before submitting.`)
      const summary = requiredText(input.summary, 'summary', WORK_LIMITS.longText)
      const contract = optionalText(input.contract, 'contract', WORK_LIMITS.longText)

      const missingWorkspaces = missingWorkspaceList(input.missingWorkspaces, work)
      const missingIds = missingWorkspaces.map((missing) => missing.workspaceId)
      work.design = {
        status: 'submitted',
        summary,
        contract,
        tasks: designTasks(input.tasks, new Set([...work.workspaceIds, ...missingIds]), new Set(work.environmentIds)),
        missingWorkspaces,
        submittedAt: timestamp(),
      }
      addEvent(work.id, 'design-submitted', 'agent', `${work.design.tasks.length} tasks`)
      return saveWork(work)
    }),

    submitTrial: (session, input) => mutate(() => {
      const { work, task } = sessionContext(session)
      const { environmentId } = session
      if (session.stage !== 'test' || !task || environmentId === undefined) {
        throw new WorkError('Only a test session with an environment can report a result.')
      }
      if (task.stage !== 'test') throw new WorkError(`The task ${task.id} is in ${task.stage}, not in test.`)
      // A round recorded since it opened means its copy of the code is from an earlier submission.
      if (task.rounds.some((round) => round.at > session.openedAt)) {
        throw new WorkError(`This session tested an earlier version of ${task.id}. Ask the user to open a new test.`)
      }
      const { outcome } = input
      if (!TRIAL_OUTCOMES.includes(outcome)) {
        throw new WorkError(`outcome must be one of: ${TRIAL_OUTCOMES.join(', ')}.`)
      }
      const environmentName = requiredText(input.environmentName, 'environmentName', WORK_LIMITS.title)
      const detail = requiredText(input.detail, 'detail')
      task.trials = [
        ...(task.trials ?? []).filter((trial) => trial.environmentId !== environmentId),
        { environmentId, environmentName, outcome, detail, at: timestamp() },
      ]
      addEvent(work.id, 'task-tried', 'agent', `${task.id} ${environmentName}: ${outcome}`, task.id)
      return saveTask(task)
    }),

    submitReport: (session, input) => mutate(() => {
      const { work, task } = sessionContext(session)
      const { stage } = session
      if (!task || (stage !== 'review' && (stage !== 'test' || session.environmentId !== undefined))) {
        throw new WorkError('Only a review, or a test without an environment, can send a report.')
      }
      if (task.stage !== stage) throw new WorkError(`The task ${task.id} is in ${task.stage}, not in ${stage}.`)
      if (task.rounds.some((round) => round.at > session.openedAt)) {
        const checked = stage === 'test' ? 'tested' : 'reviewed'
        throw new WorkError(`This session ${checked} an earlier version of ${task.id}. Ask the user to open a new ${stage}.`)
      }
      const summary = requiredText(input.summary, 'summary')
      const results = list(input.results, 'results', WORK_LIMITS.reportResults).map((item) => {
        const fields = record(item, 'Each result')
        const outcome = REPORT_OUTCOMES.find((candidate) => candidate === fields.outcome)
        if (!outcome) throw new WorkError(`outcome must be one of: ${REPORT_OUTCOMES.join(', ')}.`)
        return { outcome, subject: requiredText(fields.subject, 'subject'), detail: requiredText(fields.detail, 'detail') }
      })
      if (results.length === 0) throw new WorkError('Add at least one result.')
      if (stage === 'test') {
        const covered = new Set(
          results.filter(({ outcome }) => outcome !== 'note').map(({ subject }) => subject.toLowerCase()),
        )
        const missing = task.criteria.filter((criterion) => !covered.has(criterion.trim().toLowerCase()))
        if (missing.length > 0) {
          throw new WorkError(`Add a result for these criteria, quoting each one in subject: ${missing.join(' | ')}`)
        }
      }

      const at = timestamp()
      const report: WorkReport = {
        summary,
        results,
        provider: session.provider,
        ...(session.botId === undefined ? {} : { botId: session.botId }),
        ...(session.botName === undefined ? {} : { botName: session.botName }),
        at,
      }
      if (results.every(({ outcome }) => outcome !== 'failed')) {
        task.report = report
        addEvent(work.id, 'task-reported', 'agent', `${task.id} ${stage}`, task.id)
        return saveTask(task)
      }
      const trials = stage === 'test' ? task.trials : undefined
      return closeRound(work, task, {
        stage, passed: false, note: summary, at, report, ...(trials ? { trials } : {}),
      }, 'agent')
    }),

    submitTask: (session, input) => mutate(() => {
      const { work, task } = sessionContext(session)
      if (session.stage !== 'implement' || !task) {
        throw new WorkError('Only the session implementing a task can submit it.')
      }
      if (task.stage !== 'implement') throw new WorkError(`The task ${task.id} is in ${task.stage}, not in implement.`)
      if (isTaskStopped(task)) {
        throw new WorkError(`The task ${task.id} is stopped after failed rounds. Wait for the user to resume it.`)
      }
      const open = openQuestionsOf(task.id, read.questionsOf(work.id))
      if (open.length > 0) {
        throw new WorkError(`Wait for the answer to ${open.map((question) => question.id).join(', ')} before submitting.`)
      }
      const evidence = evidenceList(input.evidence)
      const covered = new Set(evidence.map((item) => item.criterion.toLowerCase()))
      const missing = task.criteria.filter((criterion) => !covered.has(criterion.trim().toLowerCase()))
      if (missing.length > 0) {
        throw new WorkError(`Add evidence for these criteria, quoting each one: ${missing.join(' | ')}`)
      }
      if (input.decisions !== 'recorded' && input.decisions !== 'none') {
        throw new WorkError("decisions must be 'recorded' or 'none'.")
      }
      const recorded = database.prepare("SELECT 1 FROM decisions WHERE task_id = ? AND author = 'agent'").get(task.id)
      if (input.decisions === 'recorded' && !recorded) {
        throw new WorkError("No decision is recorded for this task. Record them first or say 'none'.")
      }
      if (input.pendingDone !== undefined) {
        const done = textList(input.pendingDone, 'pendingDone', WORK_LIMITS.pendingPerWork)
        const open = new Set(read.includesOf(work.id)
          .filter((include) => include.doneAt === undefined)
          .map((include) => include.entryId))
        const unknown = done.find((id) => !open.has(id))
        if (unknown !== undefined) throw new WorkError(`The work ${work.key} has no open pending item ${unknown}.`)
        run('UPDATE work_includes SET reported_by = NULL WHERE reported_by = ?', task.id)
        for (const id of done) run('UPDATE work_includes SET reported_by = ? WHERE entry_id = ?', task.id, id)
      }
      task.evidence = evidence
      task.howToTry = optionalText(input.howToTry, 'howToTry') || undefined
      delete task.trials
      delete task.report
      task.stage = nextTaskStage(task.stage, work.flow)
      addEvent(work.id, 'task-submitted', 'agent', task.id, task.id)
      return saveTask(task)
    }),
  }
}
