const { DatabaseSync } = require("node:sqlite");

function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      primary_position TEXT NOT NULL,
      secondary_position TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY,
      organizer_id INTEGER NOT NULL REFERENCES users(id),
      invite_code TEXT NOT NULL UNIQUE,
      match_date TEXT NOT NULL,
      match_time TEXT NOT NULL,
      venue TEXT NOT NULL,
      fee_cents INTEGER CHECK (fee_cents >= 0),
      lineup_version INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      cancelled_at TEXT
    );
    CREATE TABLE IF NOT EXISTS participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL REFERENCES matches(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK (status IN ('confirmed', 'waiting')),
      UNIQUE (match_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS assignments (
      match_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      team TEXT NOT NULL CHECK (team IN ('A', 'B')),
      slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 6),
      PRIMARY KEY (match_id, team, slot),
      UNIQUE (match_id, user_id),
      FOREIGN KEY (match_id, user_id) REFERENCES participants(match_id, user_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS final_lineup (
      match_id INTEGER NOT NULL REFERENCES matches(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      team TEXT NOT NULL CHECK (team IN ('A', 'B')),
      slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 6),
      position TEXT NOT NULL,
      PRIMARY KEY (match_id, team, slot),
      UNIQUE (match_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS evaluations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL REFERENCES matches(id),
      rater_id INTEGER NOT NULL REFERENCES users(id),
      rated_id INTEGER NOT NULL REFERENCES users(id),
      effort INTEGER CHECK (effort BETWEEN 1 AND 5),
      attacking INTEGER CHECK (attacking BETWEEN 1 AND 5),
      defensive INTEGER CHECK (defensive BETWEEN 1 AND 5),
      passing INTEGER CHECK (passing BETWEEN 1 AND 5),
      shooting INTEGER CHECK (shooting BETWEEN 1 AND 5),
      created_at TEXT NOT NULL,
      UNIQUE (match_id, rater_id, rated_id),
      CHECK (rater_id != rated_id),
      FOREIGN KEY (match_id, rater_id) REFERENCES final_lineup(match_id, user_id),
      FOREIGN KEY (match_id, rated_id) REFERENCES final_lineup(match_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS evaluation_tags (
      evaluation_id INTEGER NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
      tag TEXT NOT NULL CHECK (tag IN (
        'playmaker', 'shares_ball', 'competitive', 'presses', 'team_player', 'holds_ball'
      )),
      PRIMARY KEY (evaluation_id, tag)
    );
  `);
  transaction(db, () => {
    const columns = new Set(
      db
        .prepare("PRAGMA table_info(matches)")
        .all()
        .map((column) => column.name),
    );
    if (!columns.has("lineup_version")) {
      db.exec(
        "ALTER TABLE matches ADD COLUMN lineup_version INTEGER NOT NULL DEFAULT 0",
      );
    }
    if (!columns.has("completed_at")) {
      db.exec("ALTER TABLE matches ADD COLUMN completed_at TEXT");
    }
    if (!columns.has("cancelled_at")) {
      db.exec("ALTER TABLE matches ADD COLUMN cancelled_at TEXT");
    }
  });
  return db;
}

function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

module.exports = { openDatabase, transaction };
