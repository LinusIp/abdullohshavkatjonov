// Site content lives in Cloudflare: text files (posts, gallery entries, projects,
// bio, settings) in D1, images in R2. The Pages build pulls them in before Jekyll
// runs (cloudflare/build/pull-content.mjs), so saving triggers a rebuild.
import { HttpError, requireBinding } from './http.js';
import { db } from './db.js';

const TEXT = [/^_posts\/[^/]+\.(md|markdown|html)$/, /^_gallery\/[^/]+\.md$/, /^_projects\/[^/]+\.md$/, /^_data\/(bio|settings)\.yml$/];
const IMAGE = /^media\/(gallery\/)?[^/]+\.(png|jpe?g|gif|webp|avif|svg)$/i;
const DIRS = ['_posts', '_gallery', '_projects'];
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' };

function safe(path) {
  return typeof path === 'string' && !path.includes('..') && !path.includes('//') && !path.startsWith('/');
}
export function isTextPath(path) { return safe(path) && TEXT.some((re) => re.test(path)); }
export function isImagePath(path) { return safe(path) && IMAGE.test(path); }
function check(path, ok) {
  if (!ok(path)) throw new HttpError(400, `This file cannot be edited here: ${String(path).slice(0, 120)}`);
  return path;
}

export async function listDir(env, dir) {
  if (!DIRS.includes(dir)) throw new HttpError(400, 'Unknown folder.');
  const d1 = await db(env);
  const { results } = await d1.prepare('SELECT path, body FROM content WHERE path LIKE ? ORDER BY path').bind(`${dir}/%`).all();
  return results.map((r) => ({ path: r.path, name: r.path.slice(dir.length + 1), text: r.body }));
}

export async function readFile(env, path) {
  check(path, isTextPath);
  const row = await (await db(env)).prepare('SELECT body FROM content WHERE path = ?').bind(path).first();
  if (!row) throw new HttpError(404, 'Not found.');
  return { path, text: row.body };
}

export async function allText(env) {
  const { results } = await (await db(env)).prepare('SELECT path, body, updated_at FROM content ORDER BY path').all();
  return results.map((r) => ({ path: r.path, text: r.body, updated: r.updated_at }));
}

function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// files: [{ path, text } | { path, base64 }], remove: [path]
export async function save(env, files = [], remove = []) {
  if (!files.length && !remove.length) throw new HttpError(400, 'Nothing to save.');
  const images = files.filter((f) => f.base64 != null);
  const texts = files.filter((f) => f.base64 == null);
  texts.forEach((f) => check(f.path, isTextPath));
  images.forEach((f) => check(f.path, isImagePath));
  remove.forEach((p) => check(p, isTextPath));

  if (images.length) {
    const bucket = requireBinding(env, 'MEDIA', 'Image storage (R2 binding "MEDIA")');
    // Images first, so a post never points at a picture that is not stored yet.
    await Promise.all(images.map((f) => bucket.put(f.path, fromBase64(f.base64), {
      httpMetadata: { contentType: TYPES[f.path.split('.').pop().toLowerCase()] || 'application/octet-stream' }
    })));
  }
  const d1 = await db(env);
  const statements = [
    ...texts.map((f) => d1.prepare(`INSERT INTO content (path, body, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now'))
      ON CONFLICT(path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`).bind(f.path, f.text)),
    ...remove.map((p) => d1.prepare('DELETE FROM content WHERE path = ?').bind(p))
  ];
  if (statements.length) await d1.batch(statements);
  return rebuild(env);
}

// Starts a new Pages build so the change reaches the live site.
export async function rebuild(env) {
  if (!env.DEPLOY_HOOK_URL) return { rebuilding: false };
  const res = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' });
  return { rebuilding: res.ok };
}
