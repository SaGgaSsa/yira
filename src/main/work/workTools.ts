import { ENVIRONMENT_LIMITS, sameEnvironmentName, type Environment } from '@shared/environments'
import {
  WORK_AREAS,
  WORK_LIMITS,
  decisionBefore,
  isTaskStopped,
  type Work,
  type WorkArea,
  type WorkDecision,
  type WorkDecisionLink,
  type WorkDesignTask,
  type WorkNotDone,
  type WorkQuestion,
  type WorkSession,
  type WorkSnapshot,
  type WorkTask,
  type WorkTaskData,
} from '@shared/work'
import { earlierEntries, searchText } from '@shared/workEarlier'

import type { McpToolDefinition, SessionToolProvider } from '../bots/botBridge'
import {
  findingLines,
  REPORT_OUTCOMES,
  reportLine,
  SHORT_ID_LENGTH,
  TRIAL_OUTCOMES,
  trialLine,
  WorkError,
  type WorkStore,
} from './workStoreContract'
import { areaList } from './workStoreInput'

export interface WorkToolDependencies {
  store: Pick<
    WorkStore,
    | 'snapshot'
    | 'getSession'
    | 'pendingMessages'
    | 'markMessageDelivered'
    | 'addQuestion'
    | 'joinQuestion'
    | 'addDecision'
    | 'addNotDone'
    | 'submitDesign'
    | 'submitTask'
    | 'submitTrial'
    | 'submitReport'
  >
  getWorkspaces: () => Promise<WorkToolWorkspace[]>
  /** The ones configured on this computer. */
  getEnvironments?: () => readonly Environment[]
  /** Without DBX only the tests use the environments, for their variables. */
  isDbxEnabled?: () => boolean
}

export interface WorkToolWorkspace {
  id: string
  name: string
  rootFolderPath?: string
}

type Args = Record<string, unknown>

export const MAX_WORK_CONTEXT_LENGTH = 40_000
export const MAX_SEARCH_RESULTS = 8
export const MAX_SEARCH_LENGTH = 4_000
const MAX_SEARCH_TEXT_LENGTH = 400
const TRUNCATION_NOTICE = '\n\n[Truncated: the context is longer than Yira can show. Ask the user for what is missing.]'
const NO_SESSION_MESSAGE = 'This session no longer belongs to an active work.'

// Tool definitions

function objectSchema(properties: Record<string, unknown>, required: string[]): Record<string, unknown> {
  return { type: 'object', properties, required, additionalProperties: false }
}

function textSchema(maxLength: number, description: string): Record<string, unknown> {
  return { type: 'string', maxLength, description }
}

function listSchema(items: Record<string, unknown>, maxItems: number, description: string): Record<string, unknown> {
  return { type: 'array', items, maxItems, description }
}

const AREA_GUIDE: Record<WorkArea, string> = {
  ui: 'looks, components, texts',
  ux: 'steps, notices, confirmations, controls, game feel',
  rules: 'business or game rules, calculations, validations, balance',
  assets: 'art, sound, levels, story',
  data: 'database, migrations, what is stored',
  api: 'what other modules, systems or users call or read: endpoints, commands, plugins, file formats',
  server: 'server logic, background processes, jobs',
  platform: 'operating systems, devices, screens, input hardware',
  security: 'access, permissions, secrets',
  performance: 'speed, memory, cache, frame rate',
  code: 'structure, libraries, conventions',
  testing: 'how it is tested',
  infra: 'build, configuration, installers, updates, release',
}

function areasSchema(description: string): Record<string, unknown> {
  return listSchema({ type: 'string', enum: [...WORK_AREAS] }, WORK_LIMITS.areas, description)
}

// What each area covers is said once, in decision_record.
const SAME_AREAS = 'Areas of the subject, as listed in decision_record.'
/** What the user decided without an area; only to search, as agents always know what theirs is about. */
const GENERAL_AREA = 'general' as const
type SearchArea = WorkArea | typeof GENERAL_AREA

const WORK_CONTEXT: McpToolDefinition = {
  name: 'work_context',
  description: 'Read the objective, your task, the approved design, decisions, questions and skipped items of this work.',
  inputSchema: objectSchema({}, []),
}

const DECISION_RECORD: McpToolDefinition = {
  name: 'decision_record',
  description: 'Record a reversible technical decision you took on your own, when you take it.',
  inputSchema: objectSchema({
    what: textSchema(WORK_LIMITS.text, 'What you decided.'),
    why: textSchema(WORK_LIMITS.text, 'Why.'),
    if_wrong: textSchema(WORK_LIMITS.text, 'What it costs to change it later.'),
    areas: areasSchema(
      'Set them if a later task on the subject would need to know it, such as a format, a rule or a value others build on. '
      + 'Omit them for how you did this task, such as the name or place of a function. '
      + `${WORK_AREAS.map((area) => `${area}: ${AREA_GUIDE[area]}`).join('; ')}.`,
    ),
    follows: textSchema(WORK_LIMITS.title, 'Id from decisions_search of what this one follows. Not together with goes_against.'),
    goes_against: textSchema(WORK_LIMITS.title, 'Id from decisions_search of what this one goes against.'),
  }, ['what', 'why', 'if_wrong']),
}

const DECISIONS_SEARCH: McpToolDefinition = {
  name: 'decisions_search',
  description: 'Search what other works already decided or left out in the workspaces of this one. Pass areas, query or both.',
  inputSchema: objectSchema({
    areas: listSchema({ type: 'string', enum: [...WORK_AREAS, GENERAL_AREA] }, WORK_LIMITS.areas, SAME_AREAS),
    query: textSchema(WORK_LIMITS.text, 'Words about the subject.'),
  }, []),
}

const ASK_USER: McpToolDefinition = {
  name: 'ask_user',
  description: 'Ask the user to decide. Returns at once; the answer arrives later. Pass question, context and options, or only same_as to wait for a question already open.',
  inputSchema: objectSchema({
    question: textSchema(WORK_LIMITS.text, 'The question, in the language of the work.'),
    context: textSchema(WORK_LIMITS.text, 'What the user needs to know to answer without reading your conversation.'),
    options: listSchema({ type: 'string', maxLength: WORK_LIMITS.text }, WORK_LIMITS.options, 'Possible answers.'),
    recommended: textSchema(WORK_LIMITS.text, 'The option you would pick, exactly as listed in options.'),
    areas: areasSchema(SAME_AREAS),
    same_as: textSchema(WORK_LIMITS.title, 'Id of an open question, such as P1.'),
  }, []),
}

const NOT_DONE_RECORD: McpToolDefinition = {
  name: 'not_done_record',
  description: 'Record something you leave out, so it is not lost.',
  inputSchema: objectSchema({
    what: textSchema(WORK_LIMITS.text, 'What is not done.'),
    reason: textSchema(WORK_LIMITS.text, 'Why.'),
    resume_when: textSchema(WORK_LIMITS.text, 'Condition to take it up again.'),
  }, ['what', 'reason', 'resume_when']),
}

const TASK_DATA = listSchema(objectSchema({
  environment: textSchema(WORK_LIMITS.title, 'Environment name or id.'),
  found: { type: 'boolean', description: 'false if there is no case there.' },
  detail: textSchema(WORK_LIMITS.text, 'The case to try with, or what would have to be created.'),
}, ['environment', 'found', 'detail']), ENVIRONMENT_LIMITS.perSession, 'What each environment has to try the task with.')

const designSubmit = (withData: boolean): McpToolDefinition => ({
  name: 'design_submit',
  description: 'Send the design of this work to the user for approval.',
  inputSchema: objectSchema({
    summary: textSchema(WORK_LIMITS.longText, 'What will be built and how.'),
    contract: textSchema(WORK_LIMITS.longText, 'How the workspaces connect: endpoints, formats, shared names.'),
    tasks: listSchema(objectSchema({
      workspace: textSchema(WORK_LIMITS.title, 'Workspace name or id.'),
      title: textSchema(WORK_LIMITS.title, 'Short title.'),
      description: textSchema(WORK_LIMITS.text, 'What to do, with the context a new session needs.'),
      criteria: listSchema({ type: 'string', maxLength: WORK_LIMITS.text }, WORK_LIMITS.listItems, 'Acceptance criteria.'),
      depends_on: listSchema({ type: 'integer', minimum: 1 }, WORK_LIMITS.tasksPerDesign, 'Positions (from 1) of the tasks in this list that must be done first.'),
      ...(withData ? { data: TASK_DATA } : {}),
    }, ['workspace', 'title', 'description', 'criteria']), WORK_LIMITS.tasksPerDesign, 'Tasks, each in one workspace.'),
    missing_workspaces: listSchema(objectSchema({
      workspace: textSchema(WORK_LIMITS.title, 'Workspace name or id.'),
      reason: textSchema(WORK_LIMITS.text, 'Why the work needs it.'),
    }, ['workspace', 'reason']), WORK_LIMITS.workspaces, 'Workspaces the work needs and does not include.'),
  }, ['summary', 'contract', 'tasks']),
})

const TEST_SUBMIT: McpToolDefinition = {
  name: 'test_submit',
  description: 'Report the result of your test in this environment. The user decides if the task passes.',
  inputSchema: objectSchema({
    outcome: { type: 'string', enum: [...TRIAL_OUTCOMES] },
    detail: textSchema(WORK_LIMITS.text, 'Data used, steps and result, in a few lines.'),
  }, ['outcome', 'detail']),
}

const checkSubmit = (testing: boolean): McpToolDefinition => ({
  name: 'check_submit',
  description: testing
    ? 'Report your test: one result per acceptance criterion. A failed one sends the task back to the implementer.'
    : 'Report your review. A failed result sends the task back to the implementer.',
  inputSchema: objectSchema({
    summary: textSchema(WORK_LIMITS.text, 'What you checked and what you found, in a few lines.'),
    results: listSchema(objectSchema({
      outcome: {
        type: 'string',
        enum: [...REPORT_OUTCOMES],
        description: testing
          ? 'Use note for what does not block.'
          : 'failed only for defects that block; note for what does not.',
      },
      subject: textSchema(WORK_LIMITS.text, testing ? 'The criterion, quoted as written, or what you found.' : 'What you found.'),
      detail: textSchema(
        WORK_LIMITS.text,
        testing ? 'How you verified it and what happened.' : 'Why, with file and line for a defect.',
      ),
    }, ['outcome', 'subject', 'detail']), WORK_LIMITS.reportResults, 'What you verified or found.'),
  }, ['summary', 'results']),
})

const TASK_SUBMIT: McpToolDefinition = {
  name: 'task_submit',
  description: 'Hand over your task with the evidence for each acceptance criterion. The user decides if it passes.',
  inputSchema: objectSchema({
    evidence: listSchema(objectSchema({
      criterion: textSchema(WORK_LIMITS.text, 'The criterion, as written in the task.'),
      evidence: textSchema(WORK_LIMITS.text, 'How you verified it: command and result, or where to look.'),
      needs_user: { type: 'boolean', description: 'true if only a person can judge it, such as looks, sound or feel: evidence then starts with what to check.' },
    }, ['criterion', 'evidence']), WORK_LIMITS.listItems, 'One entry per criterion.'),
    how_to_try: textSchema(WORK_LIMITS.text, 'For the user, in a few lines: what to open or run and what to look at. Omit it only if there is nothing to see or run.'),
    decisions: { type: 'string', enum: ['recorded', 'none'], description: 'recorded if you recorded your decisions; none if you took no decision.' },
    pending_done: listSchema({ type: 'string', maxLength: WORK_LIMITS.text }, WORK_LIMITS.pendingPerWork, 'Ids of the pending items of the work that your task did.'),
  }, ['evidence', 'decisions']),
}

/** `withData`: the work has environments to query, so the design says what each one has. */
function definitionsFor(session: WorkSession, withData = false): McpToolDefinition[] {
  return [
    WORK_CONTEXT,
    DECISIONS_SEARCH,
    DECISION_RECORD,
    ASK_USER,
    NOT_DONE_RECORD,
    ...(session.stage === 'design' ? [designSubmit(withData)] : []),
    ...(session.stage === 'implement' ? [TASK_SUBMIT] : []),
    ...(isTrial(session) ? [TEST_SUBMIT] : []),
    ...(isCheck(session) ? [checkSubmit(session.stage === 'test')] : []),
  ]
}

/** A test session of one environment. */
function isTrial(session: WorkSession): boolean {
  return session.stage === 'test' && session.environmentId !== undefined
}

/** A review, or a test without environment: it reports on the whole task. */
function isCheck(session: WorkSession): boolean {
  return session.stage === 'review' || (session.stage === 'test' && !isTrial(session))
}

// Claude Code cuts server instructions at 2 KB, so they stay short.
const COMMON_INSTRUCTIONS = [
  'This session is part of a Yira work. Yira keeps its shared record; use these tools so nothing is lost.',
  '- Call work_context before anything else, and again after the conversation is compacted.',
  '- Technical and reversible: decide, record it with decision_record right then, and continue. Give it areas if a later task on the subject would need to know it.',
  '- Never decide alone what changes what the people who use it see or do, the scope, a contract between workspaces, something expensive or irreversible, or what contradicts a decision in force of this work: use ask_user. Check the open questions first and use same_as.',
  '- Before deciding, check decisions_search. Pass an id in follows, or in goes_against if you differ on something technical and reversible; what changes what its users see is still asked.',
  '- Never claim as verified what you did not check or only a person can judge.',
  '- Skip nothing silently: record it with not_done_record.',
  '- After two failed attempts at the same thing, ask.',
  '- Never close the task or answer for the user.',
]

const STAGE_INSTRUCTIONS: Partial<Record<WorkSession['stage'], string>> = {
  design: '- This is the design session: read the workspaces and do not modify files. Finish with design_submit.',
  implement: [
    '- Work only in the workspace of this session. Finish with task_submit.',
    '- Before editing, read the code and ask together everything the user has to decide. If the answers change what you build, end your turn without editing: they arrive here. Never build on an assumed answer, not even the recommended one.',
  ].join('\n'),
  test: '- Test the task in this workspace without modifying files. Finish with check_submit.',
  review: '- Review the task in this workspace without modifying files. Finish with check_submit.',
}

const TRIAL_INSTRUCTIONS = '- Test the task in your own copy of the code, against your environment only, without modifying files. Finish with test_submit.'

/** An implementation builds on the answers, so it waits for them; the other stages have more to look at meanwhile. */
function afterAsking(stage: WorkSession['stage']): string {
  return stage === 'implement'
    ? 'Ask now whatever else the user has to decide. Then, if the answers change what you build, end your turn without editing; do not assume the recommended option. Do not poll: each answer arrives as a message.'
    : 'Continue with everything that does not depend on it; do not wait or poll. The answer arrives as a message, or in work_context.'
}

// Argument validation

function readText(args: Args, key: string, maxLength: number, label = key): string {
  const value = args[key]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new WorkError(`"${label}" is required and must be a non-empty string.`)
  }
  const text = value.trim()
  if (text.length > maxLength) throw new WorkError(`"${label}" must be ${maxLength} characters or fewer.`)
  return text
}

function readList(args: Args, key: string, maxItems: number, label = key): unknown[] {
  const value = args[key]
  if (!Array.isArray(value)) throw new WorkError(`"${label}" is required and must be a list.`)
  if (value.length > maxItems) throw new WorkError(`"${label}" can have at most ${maxItems} items.`)
  return value
}

function readTextList(args: Args, key: string, maxItems: number, label = key): string[] {
  return readList(args, key, maxItems, label).map((item, index) => (
    readText({ item }, 'item', WORK_LIMITS.text, `${label}[${index}]`)
  ))
}

function readObjectList(args: Args, key: string, maxItems: number): Args[] {
  return readList(args, key, maxItems).map((item, index) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new WorkError(`"${key}[${index}]" must be an object.`)
    }
    return item as Args
  })
}

function resolveWorkspaceId(
  reference: string,
  workspaces: Array<{ id: string; name: string }>,
): string {
  if (workspaces.some((workspace) => workspace.id === reference)) return reference
  const named = workspaces.filter((workspace) => workspace.name.toLowerCase() === reference.toLowerCase())
  if (named.length === 1) return named[0].id
  if (named.length > 1) {
    throw new WorkError(`Several workspaces are named "${reference}"; use one of these ids: ${named.map(({ id }) => id).join(', ')}.`)
  }
  const known = workspaces.map((workspace) => `${workspace.name} (${workspace.id})`).join(', ')
  throw new WorkError(`No workspace is named "${reference}". Workspaces: ${known}.`)
}

function readLink(args: Args): WorkDecisionLink | undefined {
  if (args.follows !== undefined && args.goes_against !== undefined) {
    throw new WorkError('Pass "follows" or "goes_against", not both.')
  }
  if (args.follows !== undefined) {
    return { entryId: readText(args, 'follows', WORK_LIMITS.title), relation: 'follows' }
  }
  if (args.goes_against !== undefined) {
    return { entryId: readText(args, 'goes_against', WORK_LIMITS.title), relation: 'against' }
  }
  return undefined
}

function readAreas(args: Args): { areas?: WorkArea[] } {
  const areas = areaList(args.areas)
  return areas ? { areas } : {}
}

function readSearchAreas(args: Args): SearchArea[] | undefined {
  if (!Array.isArray(args.areas) || !args.areas.includes(GENERAL_AREA)) return areaList(args.areas)
  const others = args.areas.filter((area) => area !== GENERAL_AREA)
  return [...(areaList(others) ?? []), GENERAL_AREA]
}

function resolveEnvironmentId(
  reference: string,
  environmentIds: readonly string[],
  environments: readonly Environment[],
): string {
  if (environmentIds.includes(reference)) return reference
  const named = environments.find((environment) => (
    environmentIds.includes(environment.id) && sameEnvironmentName(environment.name, reference)
  ))
  if (named) return named.id
  if (environmentIds.length === 0) throw new WorkError('This work has no environments: leave out "data".')
  const known = environmentIds.map((id) => `${environmentName(environments, id)} (id ${id})`).join(', ')
  throw new WorkError(`No environment of this work is named "${reference}". Environments: ${known}.`)
}

// work_context

function environmentName(environments: readonly Environment[], id: string): string {
  return environments.find((environment) => environment.id === id)?.name ?? `${id} (removed environment)`
}

function describeEnvironment(environments: readonly Environment[], id: string): string {
  const environment = environments.find((candidate) => candidate.id === id)
  return environment
    ? environment.name
    : `${id}: this environment no longer exists.`
}

function dataText({ found, detail }: WorkTaskData): string {
  return `${found ? 'There is a case' : 'No case'}. ${detail}`
}

function section(title: string, lines: string[]): string[] {
  return lines.length > 0 ? [`## ${title}\n${lines.join('\n')}`] : []
}

function bullets(items: string[]): string[] {
  return items.map((item) => `- ${item.replace(/\n/g, '\n  ')}`)
}

function imageSection({ images = [] }: Work, designing: boolean): string[] {
  if (images.length === 0) return []
  return section('Images', [
    'Open the ones your task needs.',
    ...(designing ? ['Cite them as [Image #n] in the tasks that need them.'] : []),
    ...bullets(images.map(({ number, path }) => `[Image #${number}]: ${path}`)),
  ])
}

function decisionLine(decision: WorkDecision): string {
  const labels = [decision.author, decision.taskId ?? decision.stage, ...(decision.areas ?? [])]
  const why = decision.why ? ` Why: ${decision.why}` : ''
  return `[${labels.join(', ')}] ${decision.what}${why}`
}

const PENDING_INSTRUCTIONS: Partial<Record<WorkSession['stage'], string>> = {
  design: 'Cover each of these with a task and quote its id in the task description.',
  implement: 'If your task does any of these, pass its id in pending_done when you submit it.',
}

/** What the session may query: the design and the implementation, every one of the work; a test, its own. */
function environmentSection(
  work: Work,
  session: WorkSession,
  task: WorkTask | undefined,
  environments: readonly Environment[],
  dbxEnabled: boolean,
): string[] {
  if (session.stage === 'design' || session.stage === 'implement') {
    const ids = work.environmentIds ?? []
    if (ids.length === 0 || !dbxEnabled) return []
    return section('Environments', [
      ...bullets(ids.map((id) => describeEnvironment(environments, id))),
      'Each one is the DBX connection with that name. Query them with the DBX tools and always say which environment each piece of data comes from. Do not start the application against them in this session: each test does it later, in one environment.',
      ...(session.stage === 'design'
        ? ['For each task that depends on data, look for a real case in every environment and declare it in the data of the task. Declare an environment without one too, with found false and what would have to be created.', 'Do not write in the tasks that the application cannot be started against an environment: that is only for this session.']
        : []),
    ])
  }
  const { environmentId } = session
  if (!isTrial(session) || environmentId === undefined) return []
  const found = task?.data?.find((entry) => entry.environmentId === environmentId)
  const hasVariables = Boolean(environments.find((environment) => environment.id === environmentId)?.variablesFile)
  return section('Environment of this test', [
    describeEnvironment(environments, environmentId),
    ...(dbxEnabled ? ['Its database is the DBX connection with that name: use only that one.'] : []),
    'The code is your own copy: do not modify it.',
    `Start the application against this environment${hasVariables ? ', with the variables this session already has' : ''}, and stop it when you finish. This test is meant for that, even if the task says not to: that limit was for the design and the implementation. Do not test against a copy of the database.`,
    'If there is no case to try with, create one in this environment using the application itself (its screens or its API), not by writing to the database. If you cannot, report not-tried with the reason. Do not look for one in another environment.',
    'Finish with test_submit.',
    ...(found ? [`What the design found here: ${dataText(found)}`] : []),
  ])
}

/** Changed decisions and things left undone, possibly from other works, that this one has to do. */
function pendingSection(snapshot: WorkSnapshot, workId: string, stage: WorkSession['stage']): string[] {
  const lines = snapshot.includes.filter((include) => include.workId === workId).flatMap((include) => {
    const reported = include.reportedBy ? ` Reported done by ${include.reportedBy}.` : ''
    const decision = snapshot.decisions.find((candidate) => candidate.id === include.entryId)
    if (decision) {
      const before = decisionBefore(snapshot, decision)
      return [
        `[${decision.id}] Changed decision: ${decision.what}${before ? ` Before: ${before.what}` : ''}`
        + ` Why: ${decision.why}${reported}`,
      ]
    }
    const skipped = snapshot.notDone.find((candidate) => candidate.id === include.entryId)
    return skipped ? [`[${skipped.id}] Left undone earlier: ${skipped.what} Reason: ${skipped.reason}${reported}`] : []
  })
  if (lines.length === 0) return []
  const instruction = PENDING_INSTRUCTIONS[stage]
  return section('Pending items this work takes up', [...(instruction ? [instruction] : []), ...bullets(lines)])
}

function searchAreas(areas: WorkArea[]): SearchArea[] {
  return areas.length > 0 ? areas : [GENERAL_AREA]
}

/** Only how many there are of each area, so each session reads the decisions it needs and no others. */
function earlierSection(snapshot: WorkSnapshot, work: Work): string[] {
  const amounts = new Map<SearchArea, number>()
  for (const entry of earlierEntries(snapshot, work)) {
    if (!('state' in entry) || !entry.areas) continue
    for (const area of searchAreas(entry.areas)) {
      amounts.set(area, (amounts.get(area) ?? 0) + 1)
    }
  }
  if (amounts.size === 0) return []
  // The sort is stable, so areas with the same amount keep the order of the list.
  const listed = [
    ...WORK_AREAS.filter((area) => amounts.has(area)).sort((left, right) => amounts.get(right)! - amounts.get(left)!),
    ...(amounts.has(GENERAL_AREA) ? [GENERAL_AREA] : []),
  ].map((area) => `${area} (${amounts.get(area)})`).join(', ')
  return section('Earlier decisions in these workspaces', [
    `Other works settled decisions about: ${listed}. Look them up with decisions_search before you decide about one of these.`,
  ])
}

/** What a decision of this work says about one of another work. */
function linkNote(snapshot: WorkSnapshot, { link }: WorkDecision): string {
  if (!link) return ''
  const decision = snapshot.decisions.find((candidate) => candidate.id === link.entryId)
  const entry = decision ?? snapshot.notDone.find((candidate) => candidate.id === link.entryId)
  // Once replaced, the new one already says what stands.
  if (!entry || decision?.state === 'replaced') return ''
  const verb = link.relation === 'against' ? 'Goes against' : 'Follows'
  const subject = decision ? 'an earlier decision' : 'something left out'
  return ` ${verb} ${subject}: ${entry.what.replace(/\.$/, '')}.`
}

function openQuestionLine(question: WorkQuestion, taskId: string | undefined): string {
  const options = question.options.length > 0 ? ` Options: ${question.options.join(' | ')}.` : ''
  const recommended = question.recommended ? ` Recommended: ${question.recommended}.` : ''
  const blocks = taskId && question.taskIds.includes(taskId) ? ' Your task waits for it.' : ''
  return `${question.id}: ${question.text} Context: ${question.context}${options}${recommended}${blocks}`
}

function taskSections(
  snapshot: WorkSnapshot,
  task: WorkTask,
  objective: string,
  data: string[],
  checking: boolean,
): string[] {
  const failed = task.rounds.filter((round) => !round.passed)
  return [
    // The heading stays when the objective already says what the task is.
    `## Task ${task.id}: ${task.title}${task.description === objective ? '' : `\n${task.description}`}`,
    ...section('Acceptance criteria', bullets(task.criteria)),
    ...section('What the design found per environment', bullets(data)),
    ...section('Failed rounds', bullets(failed.map((round) => [
      `${round.stage}: ${round.note}`.trimEnd(),
      ...(round.trials ?? []).map(trialLine),
      ...findingLines(round.report),
    ].join('\n')))),
    ...section('Report waiting for the user', checking && task.report
      ? [task.report.summary, ...bullets(task.report.results.map(reportLine))]
      : []),
    ...section('How to try it', task.howToTry ? [task.howToTry] : []),
    ...section('Evidence submitted', bullets(task.evidence.map((entry) => (
      `${entry.criterion}: ${entry.needsUser ? 'Only the user can judge it. ' : ''}${entry.evidence}`
    )))),
    ...section('Tasks this one depends on', task.dependsOn.flatMap((id) => {
      const dependency = snapshot.tasks.find((candidate) => candidate.id === id)
      if (!dependency) return []
      return [
        `- ${dependency.id} ${dependency.title} [${dependency.stage}]`,
        ...dependency.evidence.map((entry) => `  - ${entry.criterion}: ${entry.evidence}`),
      ]
    })),
  ]
}

function previousDesignSections(
  work: Work,
  workspaceName: (id: string) => string,
  environments: readonly Environment[],
): string[] {
  const { design } = work
  const tasks = design.tasks.map((task) => (
    `${task.number}. [${workspaceName(task.workspaceId)}] ${task.title}: ${task.description}`
    + (task.dependsOn.length > 0 ? ` (depends on ${task.dependsOn.join(', ')})` : '')
    + (task.data ?? []).map((entry) => (
      `\n   - ${environmentName(environments, entry.environmentId)}: ${dataText(entry).replace(/\n/g, '\n     ')}`
    )).join('')
  ))
  return [
    ...section('Previous design: contract', design.contract ? [design.contract] : []),
    ...section('Previous design: tasks', tasks),
    ...section('Previous design: missing workspaces', bullets(design.missingWorkspaces.map((missing) => (
      `${workspaceName(missing.workspaceId)}: ${missing.reason}`
      + (missing.resolution ? ` (user: ${missing.resolution})` : '')
    )))),
    ...section('Previous design: summary', design.summary ? [design.summary] : []),
  ]
}

/** Markdown with what the session needs; the parts that can be huge come last so a cut spares the rest. */
export function formatWorkContext(
  snapshot: WorkSnapshot,
  session: WorkSession,
  workspaces: WorkToolWorkspace[],
  environments: readonly Environment[] = [],
  dbxEnabled = false,
): string {
  const work = snapshot.works.find((candidate) => candidate.id === session.workId)
  if (!work) throw new WorkError(NO_SESSION_MESSAGE)
  const task = session.taskId === undefined
    ? undefined
    : snapshot.tasks.find((candidate) => candidate.id === session.taskId)
  const workspaceName = (id: string): string => workspaces.find((workspace) => workspace.id === id)?.name ?? id
  const designing = session.stage === 'design'
  // Only the design reads every workspace; the other sessions stay in their own folder.
  const describeWorkspace = (id: string): string => {
    const folder = designing ? workspaces.find((workspace) => workspace.id === id)?.rootFolderPath : undefined
    return `${workspaceName(id)} (id ${id}${folder ? `, folder ${folder}` : ''})`
      + (id === session.workspaceId ? ', where this session runs' : '')
  }
  const questions = snapshot.questions.filter((question) => question.workId === work.id)
  const takenElsewhere = new Set(
    snapshot.includes.filter((include) => include.workId !== work.id).map((include) => include.entryId),
  )
  const elsewhere = (entryId: string): string => (
    takenElsewhere.has(entryId) ? ' Another work applies it: do not do it here.' : ''
  )
  // A task session gets what others must respect, and the details of its own task and of the ones it builds on.
  const concerns = ({ taskId, areas }: { taskId?: string; areas?: WorkArea[] }): boolean => (
    !task || areas !== undefined || taskId === undefined || taskId === task.id || task.dependsOn.includes(taskId)
  )
  const omittedNote = (amount: number): string[] => (
    amount > 0 ? [amount === 1 ? '1 more is a detail of another task.' : `${amount} more are details of other tasks.`] : []
  )
  const decisions = snapshot.decisions
    .filter((decision) => decision.workId === work.id && decision.state !== 'replaced')
    .sort((left, right) => Number(right.author === 'user') - Number(left.author === 'user'))
  const inForce = decisions.filter(concerns)
  const notDone = snapshot.notDone.filter((entry) => entry.workId === work.id)
  const notDoneShown = notDone.filter(concerns)
  const sameCriteria = task !== undefined && JSON.stringify(task.criteria) === JSON.stringify(work.criteria)

  const blocks = [
    `# Work ${work.key}: ${work.title}\nStage: ${session.stage}`,
    ...section('Objective', [work.objective]),
    ...imageSection(work, designing),
    ...pendingSection(snapshot, work.id, session.stage),
    ...section('Work criteria', sameCriteria ? [] : bullets(work.criteria)),
    ...section('Workspaces of this work', bullets(work.workspaceIds.map(describeWorkspace))),
    ...environmentSection(work, session, task, environments, dbxEnabled),
    ...earlierSection(snapshot, work),
    ...(designing ? section('Changes the user asked for', work.design.feedback ? [work.design.feedback] : []) : []),
    ...(designing ? section('Other workspaces in Yira (ask for one with missing_workspaces)', bullets(
      workspaces.filter(({ id }) => !work.workspaceIds.includes(id)).map(({ id }) => describeWorkspace(id)),
    )) : []),
    ...(task ? taskSections(snapshot, task, work.objective, session.stage === 'implement'
      ? (task.data ?? []).map((entry) => `${environmentName(environments, entry.environmentId)}: ${dataText(entry)}`)
      : [], session.stage === 'test' || session.stage === 'review') : []),
    ...section('Open questions', bullets(questions
      .filter((question) => question.answer === undefined)
      .map((question) => openQuestionLine(question, session.taskId)))),
    ...section('Decisions in force', [
      ...bullets(inForce.map((decision) => (
        decisionLine(decision) + elsewhere(decision.id)
        + (decision.dismissedAt ? ' The user does not want the code changed for it.' : '')
        + linkNote(snapshot, decision)
      ))),
      ...omittedNote(decisions.length - inForce.length),
    ]),
    ...section('Not done', [
      ...bullets(notDoneShown.map((entry) => `${entry.what} Reason: ${entry.reason} ` + (entry.dismissedAt
        ? 'Dismissed by the user: do not work on it or record it again.'
        : `Resume when: ${entry.resumeWhen}`) + elsewhere(entry.id))),
      ...omittedNote(notDone.length - notDoneShown.length),
    ]),
    ...(designing ? previousDesignSections(work, workspaceName, environments) : []),
    // The summary is what the design session told the user; the tasks already carry what to do.
    ...section('Approved design: contract', !designing && work.design.status === 'approved' && work.design.contract
      ? [work.design.contract]
      : []),
  ]

  return cut(blocks.join('\n\n'))
}

function cut(text: string): string {
  if (text.length <= MAX_WORK_CONTEXT_LENGTH) return text
  return `${text.slice(0, MAX_WORK_CONTEXT_LENGTH - TRUNCATION_NOTICE.length)}${TRUNCATION_NOTICE}`
}

// decisions_search

function queryWords(query: string): string[] {
  const words = searchText(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const long = words.filter((word) => word.length >= 3)
  // Without its ending, a plural also finds its singular.
  return [...new Set((long.length > 0 ? long : words).map((word) => (word.length > 4 ? word.replace(/e?s$/, '') : word)))]
}

function matchedWords(snapshot: WorkSnapshot, entry: WorkDecision | WorkNotDone, words: string[]): string[] {
  const task = snapshot.tasks.find((candidate) => candidate.id === entry.taskId)
  const work = snapshot.works.find((candidate) => candidate.id === entry.workId)
  const content = searchText([
    entry.what, 'state' in entry ? entry.why : entry.reason, work?.title, task?.title, task?.id,
  ].join('\n'))
  return words.filter((word) => content.includes(word))
}

/**
 * The entries with any of the words, best first: a word found in many of them says little about the subject. Those
 * scoring under half of the best one are left out.
 */
function rankEntries<T extends WorkDecision | WorkNotDone>(snapshot: WorkSnapshot, entries: T[], words: string[]): T[] {
  const found = entries
    .map((entry) => ({ entry, matches: matchedWords(snapshot, entry, words) }))
    .filter(({ matches }) => matches.length > 0)
  const weights = new Map(words.map((word) => [
    word,
    Math.log(1 + entries.length / Math.max(1, found.filter(({ matches }) => matches.includes(word)).length)),
  ]))
  const score = (matches: string[]): number => matches.reduce((total, word) => total + weights.get(word)!, 0)
  // The sort is stable, so entries with the same words stay latest first.
  const ranked = found
    .map(({ entry, matches }) => ({ entry, score: score(matches) }))
    .sort((left, right) => right.score - left.score)
  return ranked.filter(({ score }) => score >= ranked[0]!.score / 2).map(({ entry }) => entry)
}

function clip(text: string): string {
  return text.length > MAX_SEARCH_TEXT_LENGTH ? `${text.slice(0, MAX_SEARCH_TEXT_LENGTH - 1)}…` : text
}

/** An answer is recorded after its question, so a long question must not take it out. */
function clipDecision(what: string): string {
  const answer = what.lastIndexOf('\nAnswer: ')
  return answer < 0 ? clip(what) : `${clip(what.slice(0, answer))}\n${clip(what.slice(answer + 1))}`
}

function earlierLine(snapshot: WorkSnapshot, entry: WorkDecision | WorkNotDone, workId: string): string {
  const shortId = (id: string): string => id.slice(0, SHORT_ID_LENGTH)
  const include = snapshot.includes.find((candidate) => candidate.entryId === entry.id)
  const taken = !include || include.doneAt !== undefined
    ? ''
    : include.workId === workId ? ' This work takes it up.' : ' Another work takes it up: do not do it here.'
  const why = 'state' in entry ? entry.why : entry.reason
  const body = clipDecision(entry.what) + (why ? ` Why: ${clip(why)}` : '')
  if (!('state' in entry)) {
    const label = entry.dismissedAt ? 'Dismissed by the user' : 'Left out'
    return `[${shortId(entry.id)}] ${label}: ${body}${taken}`
  }
  const author = entry.author === 'user' ? 'User' : 'Agent'
  const { link } = entry
  // Once replaced, the new one already says what stands.
  const against = link?.relation === 'against'
    && !snapshot.decisions.some(({ id, state }) => id === link.entryId && state === 'replaced')
    ? ` Goes against [${shortId(link.entryId)}].`
    : ''
  const unapplied = entry.pendingAt !== undefined
    && include?.doneAt === undefined
  const state = unapplied
    ? ' Not in the code yet.' + (entry.dismissedAt ? ' The user does not want the code changed for it.' : '')
    : ''
  return `[${shortId(entry.id)}] ${author}: ${body}${state}${taken}${against}`
}

/** As many whole lines as fit, after saying how many do not. The first one always goes. */
function listWithin(lines: string[]): string {
  for (let shown = Math.min(lines.length, MAX_SEARCH_RESULTS); ; shown -= 1) {
    const hidden = lines.length - shown
    const text = [
      ...(hidden > 0 ? [`${hidden} more not shown: use more specific words.`] : []),
      ...lines.slice(0, shown),
    ].join('\n')
    if (text.length <= MAX_SEARCH_LENGTH || shown <= 1) return text
  }
}

function searchDecisions(
  snapshot: WorkSnapshot,
  session: WorkSession,
  areas: SearchArea[] | undefined,
  query: string | undefined,
): string {
  const work = snapshot.works.find((candidate) => candidate.id === session.workId)
  if (!work) throw new WorkError(NO_SESSION_MESSAGE)
  const entries = earlierEntries(snapshot, work)
  if (entries.length === 0) return 'No other work has decided or left out anything in these workspaces.'
  const inScope = entries.filter((entry) => {
    const own = 'state' in entry && entry.areas ? searchAreas(entry.areas) : []
    if (!areas || own.some((area) => areas.includes(area))) return true
    // Words also reach what has no area: general decisions and things left out.
    return query !== undefined && (own.length === 0 || own.includes(GENERAL_AREA))
  })
  const found = query === undefined ? inScope : rankEntries(snapshot, inScope, queryWords(query))
  if (found.length === 0) {
    if (query === undefined) return 'Nothing earlier in those areas.'
    return areas
      ? 'Nothing earlier about that in those areas. Try again without "areas".'
      : 'Nothing earlier about that. Try other words.'
  }
  return listWithin(bullets(found.map((entry) => earlierLine(snapshot, entry, work.id))))
}

// Calls

async function submitDesign(deps: WorkToolDependencies, session: WorkSession, args: Args): Promise<string> {
  const summary = readText(args, 'summary', WORK_LIMITS.longText)
  if (typeof args.contract !== 'string' || args.contract.length > WORK_LIMITS.longText) {
    throw new WorkError(`"contract" is required and must be ${WORK_LIMITS.longText} characters or fewer.`)
  }
  const workspaces = await deps.getWorkspaces()
  const workspaceOf = (entry: Args, label: string): string => (
    resolveWorkspaceId(readText(entry, 'workspace', WORK_LIMITS.title, `${label}.workspace`), workspaces)
  )

  const environments = deps.getEnvironments?.() ?? []
  const environmentIds = deps.store.snapshot().works.find((work) => work.id === session.workId)?.environmentIds ?? []
  const dataOf = (task: Args, label: string): WorkTaskData[] => (
    readObjectList(task, 'data', ENVIRONMENT_LIMITS.perSession).map((entry, index) => {
      const path = `${label}.data[${index}]`
      const reference = readText(entry, 'environment', WORK_LIMITS.title, `${path}.environment`)
      if (typeof entry.found !== 'boolean') throw new WorkError(`"${path}.found" must be true or false.`)
      return {
        environmentId: resolveEnvironmentId(reference, environmentIds, environments),
        found: entry.found,
        detail: readText(entry, 'detail', WORK_LIMITS.text, `${path}.detail`),
      }
    })
  )

  const tasks = readObjectList(args, 'tasks', WORK_LIMITS.tasksPerDesign).map((task, index): WorkDesignTask => {
    const label = `tasks[${index}]`
    const dependsOn = task.depends_on === undefined
      ? []
      : readList(task, 'depends_on', WORK_LIMITS.tasksPerDesign, `${label}.depends_on`)
    if (!dependsOn.every((number) => typeof number === 'number' && Number.isInteger(number) && number >= 1)) {
      throw new WorkError(`"${label}.depends_on" must list task positions, from 1.`)
    }
    return {
      number: index + 1,
      workspaceId: workspaceOf(task, label),
      title: readText(task, 'title', WORK_LIMITS.title, `${label}.title`),
      description: readText(task, 'description', WORK_LIMITS.text, `${label}.description`),
      criteria: readTextList(task, 'criteria', WORK_LIMITS.listItems, `${label}.criteria`),
      dependsOn: dependsOn as number[],
      ...(task.data === undefined ? {} : { data: dataOf(task, label) }),
    }
  })
  const missingWorkspaces = args.missing_workspaces === undefined
    ? []
    : readObjectList(args, 'missing_workspaces', WORK_LIMITS.workspaces).map((entry, index) => ({
      workspaceId: workspaceOf(entry, `missing_workspaces[${index}]`),
      reason: readText(entry, 'reason', WORK_LIMITS.text, `missing_workspaces[${index}].reason`),
    }))

  deps.store.submitDesign(session, { summary, contract: args.contract.trim(), tasks, missingWorkspaces })
  return `Design sent with ${tasks.length} tasks. Wait for the user to review it; do not implement anything.`
}

async function runTool(
  deps: WorkToolDependencies,
  session: WorkSession,
  name: string,
  args: Args,
): Promise<string> {
  switch (name) {
    case 'work_context':
      return formatWorkContext(
        deps.store.snapshot(), session, await deps.getWorkspaces(), deps.getEnvironments?.() ?? [], deps.isDbxEnabled?.() === true,
      )
    case 'decisions_search': {
      const areas = readSearchAreas(args)
      const query = args.query === undefined ? undefined : readText(args, 'query', WORK_LIMITS.text)
      if (!areas && query === undefined) throw new WorkError('Pass "areas", "query" or both.')
      return searchDecisions(deps.store.snapshot(), session, areas, query)
    }
    case 'decision_record': {
      const link = readLink(args)
      const areas = readAreas(args)
      const decision = deps.store.addDecision(session, {
        what: readText(args, 'what', WORK_LIMITS.text),
        why: readText(args, 'why', WORK_LIMITS.text),
        ifWrong: readText(args, 'if_wrong', WORK_LIMITS.text),
        ...areas,
        ...(link ? { link } : {}),
      })
      const kept = decision.areas?.length ? ` under ${decision.areas.join(', ')}.` : `. It stays in this ${session.taskId === undefined ? 'work' : 'task'}.`
      const shown = link?.relation === 'against' ? ' The user will see it next to the earlier one.' : ''
      return `Decision ${decision.id} recorded${kept}${shown}`
    }
    case 'ask_user': {
      if (args.same_as !== undefined) {
        if (args.question !== undefined) throw new WorkError('Pass "same_as" or a new question, not both.')
        const joined = deps.store.joinQuestion(session, readText(args, 'same_as', WORK_LIMITS.title))
        return `This session now waits for ${joined.id} too. ${afterAsking(session.stage)}`
      }
      const question = deps.store.addQuestion(session, {
        text: readText(args, 'question', WORK_LIMITS.text),
        context: readText(args, 'context', WORK_LIMITS.text),
        options: readTextList(args, 'options', WORK_LIMITS.options),
        ...(args.recommended === undefined ? {} : { recommended: readText(args, 'recommended', WORK_LIMITS.text) }),
        ...readAreas(args),
      })
      return `Question ${question.id} sent to the user. ${afterAsking(session.stage)}`
    }
    case 'not_done_record': {
      const entry = deps.store.addNotDone(session, {
        what: readText(args, 'what', WORK_LIMITS.text),
        reason: readText(args, 'reason', WORK_LIMITS.text),
        resumeWhen: readText(args, 'resume_when', WORK_LIMITS.text),
      })
      return `Recorded as not done (${entry.id}).`
    }
    case 'design_submit':
      return submitDesign(deps, session, args)
    case 'task_submit': {
      const evidence = readObjectList(args, 'evidence', WORK_LIMITS.listItems).map((entry, index) => ({
        criterion: readText(entry, 'criterion', WORK_LIMITS.text, `evidence[${index}].criterion`),
        evidence: readText(entry, 'evidence', WORK_LIMITS.text, `evidence[${index}].evidence`),
        ...(entry.needs_user === true ? { needsUser: true as const } : {}),
      }))
      const decisions = args.decisions
      if (decisions !== 'recorded' && decisions !== 'none') {
        throw new WorkError('"decisions" must be "recorded" or "none".')
      }
      const task = deps.store.submitTask(session, {
        evidence,
        ...(args.how_to_try === undefined ? {} : { howToTry: readText(args, 'how_to_try', WORK_LIMITS.text) }),
        decisions,
        ...(args.pending_done === undefined
          ? {}
          : { pendingDone: readTextList(args, 'pending_done', WORK_LIMITS.pendingPerWork) }),
      })
      return `Task ${task.id} submitted. The user decides if it passes; do not close it.`
    }
    case 'test_submit': {
      const outcome = TRIAL_OUTCOMES.find((candidate) => candidate === args.outcome)
      if (!outcome) throw new WorkError('"outcome" must be "passed", "failed" or "not-tried".')
      const detail = readText(args, 'detail', WORK_LIMITS.text)
      const environmentId = session.environmentId!
      const name = deps.getEnvironments?.().find((environment) => environment.id === environmentId)?.name
        ?? environmentId
      const task = deps.store.submitTrial(session, { environmentName: name, outcome, detail })
      return `Result of ${task.id} in ${name} recorded. The user decides if it passes; do not close it.`
    }
    case 'check_submit': {
      const summary = readText(args, 'summary', WORK_LIMITS.text)
      const results = readObjectList(args, 'results', WORK_LIMITS.reportResults).map((entry, index) => {
        const outcome = REPORT_OUTCOMES.find((candidate) => candidate === entry.outcome)
        if (!outcome) {
          throw new WorkError(`"results[${index}].outcome" must be one of: ${REPORT_OUTCOMES.join(', ')}.`)
        }
        return {
          outcome,
          subject: readText(entry, 'subject', WORK_LIMITS.text, `results[${index}].subject`),
          detail: readText(entry, 'detail', WORK_LIMITS.text, `results[${index}].detail`),
        }
      })
      const task = deps.store.submitReport(session, { summary, results })
      if (task.stage === session.stage) {
        return `Report of ${task.id} recorded. The user decides if it passes; do not close it.`
      }
      const stopped = isTaskStopped(task) ? ' It is stopped after failed rounds and waits for the user.' : ''
      return `${task.id} goes back to implement with your findings.${stopped}`
    }
    default:
      throw new WorkError('Unknown tool')
  }
}

/** Messages waiting for the session travel with the next answer, so none is read late. */
function takeMessages(deps: WorkToolDependencies, session: WorkSession): string {
  const messages = deps.store.pendingMessages().filter((message) => (
    message.workspaceId === session.workspaceId && message.tileId === session.tileId
  ))
  if (messages.length === 0) return ''
  for (const message of messages) deps.store.markMessageDelivered(message.id)
  return `\n\n---\nMessages from Yira:\n${messages.map((message) => message.text).join('\n\n')}`
}

/** Tools for the sessions Yira opened for a work; the session says who is calling. */
export function createWorkToolProvider(deps: WorkToolDependencies): SessionToolProvider {
  return {
    isAvailable: (scope) => deps.store.getSession(scope.workspaceId, scope.tileId) !== null,
    definitions(scope) {
      const session = deps.store.getSession(scope.workspaceId, scope.tileId)
      if (!session) return []
      const withData = session.stage === 'design' && deps.isDbxEnabled?.() === true
        && deps.store.snapshot().works.some((work) => work.id === session.workId && work.environmentIds !== undefined)
      return definitionsFor(session, withData)
    },
    instructions(scope) {
      const session = deps.store.getSession(scope.workspaceId, scope.tileId)
      if (!session) return ''
      const stage = isTrial(session) ? TRIAL_INSTRUCTIONS : STAGE_INSTRUCTIONS[session.stage] ?? ''
      return [...COMMON_INSTRUCTIONS, stage].join('\n').trim()
    },
    async call(name, args, scope) {
      const session = deps.store.getSession(scope.workspaceId, scope.tileId)
      if (!session) throw new WorkError(NO_SESSION_MESSAGE)
      if (!definitionsFor(session).some((tool) => tool.name === name)) {
        throw new WorkError(`${name} is not available in the ${session.stage} stage.`)
      }
      let reply: string
      try {
        reply = await runTool(deps, session, name, args)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new WorkError(`${message}${takeMessages(deps, session)}`)
      }
      return `${reply}${takeMessages(deps, session)}`
    },
  }
}
