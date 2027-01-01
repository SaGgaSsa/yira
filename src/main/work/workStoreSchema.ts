import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { WorkError } from './workStoreContract'

/** One entry per schema version, in order. Never edit a released entry; add a new one. */
export const WORK_MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE works (
    id TEXT PRIMARY KEY,
    work_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    objective TEXT NOT NULL,
    criteria TEXT NOT NULL,
    flow TEXT NOT NULL,
    phase TEXT NOT NULL,
    design TEXT NOT NULL,
    discard_reason TEXT,
    next_task_number INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE work_workspaces (
    work_id TEXT NOT NULL REFERENCES works (id),
    workspace_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (work_id, workspace_id)
  );
  CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works (id),
    number INTEGER NOT NULL,
    workspace_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    criteria TEXT NOT NULL,
    depends_on TEXT NOT NULL,
    stage TEXT NOT NULL,
    evidence TEXT NOT NULL,
    rounds TEXT NOT NULL,
    failed_rounds INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (work_id, number)
  );
  CREATE TABLE questions (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    work_id TEXT NOT NULL REFERENCES works (id),
    stage TEXT NOT NULL,
    text TEXT NOT NULL,
    context TEXT NOT NULL,
    options TEXT NOT NULL,
    recommended TEXT,
    answer TEXT,
    answered_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE question_tasks (
    question_number INTEGER NOT NULL REFERENCES questions (number),
    task_id TEXT NOT NULL REFERENCES tasks (id),
    PRIMARY KEY (question_number, task_id)
  );
  CREATE TABLE question_sessions (
    question_number INTEGER NOT NULL REFERENCES questions (number),
    workspace_id TEXT NOT NULL,
    tile_id TEXT NOT NULL,
    task_id TEXT,
    stage TEXT NOT NULL,
    PRIMARY KEY (question_number, workspace_id, tile_id)
  );
  CREATE TABLE decisions (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works (id),
    task_id TEXT REFERENCES tasks (id),
    stage TEXT NOT NULL,
    what TEXT NOT NULL,
    why TEXT NOT NULL,
    if_wrong TEXT NOT NULL,
    author TEXT NOT NULL,
    state TEXT NOT NULL,
    replaced_by TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE not_done (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works (id),
    task_id TEXT REFERENCES tasks (id),
    stage TEXT NOT NULL,
    what TEXT NOT NULL,
    reason TEXT NOT NULL,
    resume_when TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL,
    tile_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    work_id TEXT NOT NULL REFERENCES works (id),
    task_id TEXT REFERENCES tasks (id),
    stage TEXT NOT NULL,
    opened_at TEXT NOT NULL,
    UNIQUE (workspace_id, tile_id)
  );
  CREATE TABLE messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    workspace_id TEXT NOT NULL,
    tile_id TEXT NOT NULL,
    work_id TEXT NOT NULL REFERENCES works (id),
    task_id TEXT,
    stage TEXT NOT NULL,
    question_number INTEGER,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    delivered_at TEXT,
    discarded_at TEXT
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    work_id TEXT NOT NULL REFERENCES works (id),
    task_id TEXT,
    type TEXT NOT NULL,
    author TEXT NOT NULL,
    detail TEXT NOT NULL,
    at TEXT NOT NULL
  );
  `,
  'ALTER TABLE not_done ADD COLUMN dismissed_at TEXT;',
  // The first update fills in the changes of the user that were made when no session could apply them any more;
  // the second, what the user had discarded, which is resolved.
  `
  ALTER TABLE decisions ADD COLUMN pending_at TEXT;
  ALTER TABLE decisions ADD COLUMN dismissed_at TEXT;
  CREATE TABLE work_includes (
    entry_id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works (id),
    reported_by TEXT REFERENCES tasks (id),
    done_at TEXT
  );
  UPDATE decisions SET pending_at = created_at
  WHERE author = 'user' AND state = 'accepted'
    AND id IN (SELECT replaced_by FROM decisions WHERE replaced_by IS NOT NULL)
    AND (
      EXISTS (SELECT 1 FROM tasks t WHERE t.id = decisions.task_id
        AND t.stage IN ('done', 'discarded') AND t.updated_at <= decisions.created_at)
      OR EXISTS (SELECT 1 FROM works w WHERE w.id = decisions.work_id
        AND w.phase IN ('done', 'discarded') AND w.updated_at <= decisions.created_at)
    );
  UPDATE not_done SET dismissed_at = created_at WHERE author = 'user' AND dismissed_at IS NULL;
  `,
  `
  ALTER TABLE decisions ADD COLUMN link_entry TEXT;
  ALTER TABLE decisions ADD COLUMN link_relation TEXT;
  `,
  // What the user decided holds for other works, except adding or leaving out a workspace, which concerns only its own.
  `
  ALTER TABLE decisions ADD COLUMN areas TEXT;
  ALTER TABLE questions ADD COLUMN areas TEXT;
  UPDATE decisions SET areas = '[]'
  WHERE author = 'user'
    AND NOT (stage = 'design' AND (what LIKE 'Add the workspace %' OR what LIKE 'Leave the workspace %'));
  `,
  'ALTER TABLE tasks ADD COLUMN how_to_try TEXT',
  `
  ALTER TABLE works ADD COLUMN environments TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE tasks ADD COLUMN data TEXT;
  ALTER TABLE tasks ADD COLUMN trials TEXT;
  ALTER TABLE sessions ADD COLUMN environment_id TEXT;
  ALTER TABLE sessions ADD COLUMN worktree_root TEXT;
  ALTER TABLE messages ADD COLUMN environment_id TEXT;
  ALTER TABLE question_sessions ADD COLUMN environment_id TEXT;
  `,
  "ALTER TABLE works ADD COLUMN images TEXT NOT NULL DEFAULT '[]';",
  `
  ALTER TABLE works ADD COLUMN bots TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE tasks ADD COLUMN report TEXT;
  ALTER TABLE sessions ADD COLUMN bot_id TEXT;
  ALTER TABLE sessions ADD COLUMN bot_name TEXT;
  `,
]

function schemaVersion(database: DatabaseSync): number {
  return Number(database.prepare('PRAGMA user_version').get()?.user_version ?? 0)
}

function migrate(database: DatabaseSync, databasePath: string, migrations: readonly string[]): void {
  const version = schemaVersion(database)
  if (version > migrations.length) {
    throw new WorkError('The work database was created by a newer version of Yira. Update Yira to open it.')
  }

  // Both pragmas come after the version check: switching the journal mode writes to the file.
  database.exec('PRAGMA journal_mode = WAL')
  database.exec('PRAGMA foreign_keys = ON')
  if (version === migrations.length) return

  const backupPath = `${databasePath}.v${version}.bak`
  if (version > 0 && !existsSync(backupPath)) database.prepare('VACUUM INTO ?').run(backupPath)

  database.exec('BEGIN IMMEDIATE')
  try {
    for (let next = schemaVersion(database); next < migrations.length; next += 1) {
      database.exec(migrations[next]!)
      database.exec(`PRAGMA user_version = ${next + 1}`)
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export function openWorkDatabase(
  databasePath: string,
  migrations: readonly string[] = WORK_MIGRATIONS,
): DatabaseSync {
  mkdirSync(dirname(databasePath), { recursive: true })
  const database = new DatabaseSync(databasePath)
  try {
    database.exec('PRAGMA busy_timeout = 5000')
    migrate(database, databasePath, migrations)
  } catch (error) {
    database.close()
    throw error
  }
  return database
}
