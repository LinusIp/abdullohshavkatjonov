-- Buddy ideas board. Users are seeded by hand (four people); passwords are stored as PBKDF2-SHA256 hashes.
CREATE TABLE IF NOT EXISTS users (
  name TEXT PRIMARY KEY,          -- login name, lower case: abdulloh, inomjon, jaloliddin, qilichbek
  display TEXT NOT NULL,
  color TEXT NOT NULL,
  salt TEXT NOT NULL,             -- hex
  hash TEXT NOT NULL,             -- hex, PBKDF2-SHA256, 100,000 iterations
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ideas (
  id TEXT PRIMARY KEY,
  author TEXT NOT NULL REFERENCES users(name),
  kind TEXT NOT NULL DEFAULT 'idea', -- 'topic': a big branch off Main (Abdulloh only); 'idea': a small branch inside one
  branch TEXT REFERENCES ideas(id), -- an idea's topic
  lane TEXT NOT NULL,             -- 'main' once merged, else the author's own name
  status TEXT NOT NULL DEFAULT 'draft', -- draft, pending, review or merged
  parent TEXT REFERENCES ideas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL     -- ms since epoch
);
CREATE INDEX IF NOT EXISTS ideas_created ON ideas(created_at);
CREATE TABLE IF NOT EXISTS images (
  key TEXT PRIMARY KEY,           -- R2 object key
  idea TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_failures (
  name TEXT NOT NULL,
  at INTEGER NOT NULL
);
