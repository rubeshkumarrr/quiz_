import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const configuredPath = process.env.SQLITE_PATH;
const databasePath = configuredPath
  ? resolve(process.cwd(), configuredPath)
  : resolve(here, '../data/livequiz.sqlite');
export const uploadsDir = resolve(dirname(databasePath), 'uploads');
mkdirSync(dirname(databasePath), { recursive: true });
mkdirSync(uploadsDir, { recursive: true });

export const db = new Database(databasePath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('temp_store = MEMORY');
db.pragma('cache_size = -16000');
db.pragma('mmap_size = 67108864');
db.pragma('busy_timeout = 5000');
db.exec(`
  CREATE TABLE IF NOT EXISTS quizzes (
    code TEXT PRIMARY KEY,
    pin TEXT NOT NULL UNIQUE,
    host_token TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'lobby' CHECK(status IN ('lobby', 'active', 'paused', 'finished')),
    current_question_index INTEGER NOT NULL DEFAULT -1,
    question_closed INTEGER NOT NULL DEFAULT 0,
    question_started_at INTEGER,
    ends_at INTEGER,
    paused_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS questions (
    quiz_code TEXT NOT NULL REFERENCES quizzes(code) ON DELETE CASCADE,
    question_index INTEGER NOT NULL,
    prompt TEXT NOT NULL,
    image_url TEXT,
    correct_index INTEGER NOT NULL,
    time_limit INTEGER NOT NULL DEFAULT 30 CHECK(time_limit BETWEEN 5 AND 180),
    PRIMARY KEY (quiz_code, question_index)
  );
  CREATE TABLE IF NOT EXISTS options (
    quiz_code TEXT NOT NULL,
    question_index INTEGER NOT NULL,
    option_index INTEGER NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (quiz_code, question_index, option_index),
    FOREIGN KEY (quiz_code, question_index) REFERENCES questions(quiz_code, question_index) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS participants (
    quiz_code TEXT NOT NULL REFERENCES quizzes(code) ON DELETE CASCADE,
    id TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL COLLATE NOCASE,
    score INTEGER NOT NULL DEFAULT 0,
    connected INTEGER NOT NULL DEFAULT 1,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (quiz_code, id),
    UNIQUE (quiz_code, name)
  );
  CREATE TABLE IF NOT EXISTS answers (
    quiz_code TEXT NOT NULL,
    participant_id TEXT NOT NULL,
    question_index INTEGER NOT NULL,
    choice_index INTEGER NOT NULL,
    correct INTEGER NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    answered_at INTEGER NOT NULL,
    PRIMARY KEY (quiz_code, participant_id, question_index),
    FOREIGN KEY (quiz_code, participant_id) REFERENCES participants(quiz_code, id) ON DELETE CASCADE,
    FOREIGN KEY (quiz_code, question_index) REFERENCES questions(quiz_code, question_index) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_quizzes_status_ends_at ON quizzes(status, ends_at);
  CREATE INDEX IF NOT EXISTS idx_participants_quiz_score ON participants(quiz_code, score DESC);
  CREATE INDEX IF NOT EXISTS idx_answers_quiz_question ON answers(quiz_code, question_index);
`);

const questionColumns = db.prepare('PRAGMA table_info(questions)').all();
if (!questionColumns.some((column) => column.name === 'image_url')) {
  db.exec('ALTER TABLE questions ADD COLUMN image_url TEXT');
}

export function closeDatabase() {
  if (db.open) db.close();
}
