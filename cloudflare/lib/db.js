// D1 schema. Tables are created on first use, so there is no migration step.
import { requireBinding } from './http.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS comments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     item TEXT NOT NULL,
     name TEXT NOT NULL,
     body TEXT NOT NULL,
     rating INTEGER,
     status TEXT NOT NULL DEFAULT 'pending',
     ip_hash TEXT,
     created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
   )`,
  `CREATE INDEX IF NOT EXISTS comments_item ON comments (item, status)`,
  `CREATE INDEX IF NOT EXISTS comments_status ON comments (status, created_at)`,
  `CREATE TABLE IF NOT EXISTS likes (
     item TEXT NOT NULL,
     visitor TEXT NOT NULL,
     ip_hash TEXT,
     created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
     PRIMARY KEY (item, visitor)
   )`,
  // Site content: one row per file the Jekyll build needs (posts, gallery, projects, data).
  `CREATE TABLE IF NOT EXISTS content (
     path TEXT PRIMARY KEY,
     body TEXT NOT NULL,
     updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
   )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
     ip_hash TEXT NOT NULL,
     at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS login_attempts_ip ON login_attempts (ip_hash, at)`
];

let ready = null;

export async function db(env) {
  const d1 = requireBinding(env, 'DB', 'The database (D1 binding "DB")');
  if (!ready) {
    ready = d1.batch(SCHEMA.map((sql) => d1.prepare(sql))).catch((err) => { ready = null; throw err; });
  }
  await ready;
  return d1;
}
