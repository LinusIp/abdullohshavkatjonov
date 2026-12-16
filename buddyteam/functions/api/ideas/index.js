import { currentUser, fail, json, sameOrigin } from '../_lib.js';

export const BRANCH_OWNER = 'abdulloh';
export const STATUSES = ['draft', 'pending', 'review', 'merged'];
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Every idea, oldest first, with its image keys. */
export async function onRequestGet({ request, env }) {
  if (!(await currentUser(request, env))) return fail(401, 'Not signed in.');
  const [ideas, images] = await env.BUDDY_DB.batch([
    env.BUDDY_DB.prepare('SELECT id, author, lane, status, parent, title, body, created_at FROM ideas ORDER BY created_at, id'),
    env.BUDDY_DB.prepare('SELECT key, idea FROM images ORDER BY idea, position'),
  ]);
  const byIdea = new Map();
  for (const img of images.results) {
    if (!byIdea.has(img.idea)) byIdea.set(img.idea, []);
    byIdea.get(img.idea).push(img.key);
  }
  return json({ ideas: ideas.results.map((i) => ({ ...i, images: byIdea.get(i.id) || [] })) });
}

/** A new idea: multipart form with title, body, lane ('main' or your own), optional parent and images. */
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return fail(403, 'Wrong origin.');
  const me = await currentUser(request, env);
  if (!me) return fail(401, 'Not signed in.');
  let form;
  try { form = await request.formData(); } catch { return fail(400, 'Send the idea as a form.'); }
  const title = String(form.get('title') || '').trim();
  const body = String(form.get('body') || '').trim();
  const status = String(form.get('status') || 'draft');
  if (!STATUSES.includes(status)) return fail(400, 'Status must be Draft, Pending, Review or Merged.');
  const lane = status === 'merged' ? 'main' : me;
  const parent = String(form.get('parent') || '') || null;
  if (!title || title.length > 120) return fail(400, 'Give the idea a title of up to 120 characters.');
  if (body.length > 10000) return fail(400, 'Keep the text under 10,000 characters.');
  // Only the board's owner starts new branches off Main; everyone can build on an existing idea.
  if (!parent && me !== BRANCH_OWNER) return fail(403, 'Only Abdulloh can start a new branch. Open an idea and use "Build on this idea".');
  if (parent && !(await env.BUDDY_DB.prepare('SELECT id FROM ideas WHERE id = ?').bind(parent).first())) return fail(400, 'The idea you branched from no longer exists.');

  const files = form.getAll('images').filter((f) => typeof f === 'object' && f.size > 0);
  if (files.length > MAX_IMAGES) return fail(400, 'Up to ' + MAX_IMAGES + ' images per idea.');
  for (const f of files) {
    if (!IMAGE_TYPES[f.type]) return fail(400, 'Images must be PNG, JPEG, WebP or GIF.');
    if (f.size > MAX_IMAGE_BYTES) return fail(400, 'Each image must be under 10 MB.');
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const keys = [];
  for (const [i, f] of files.entries()) {
    const key = id + '/' + i + '.' + IMAGE_TYPES[f.type];
    await env.BUDDY_MEDIA.put(key, f.stream(), { httpMetadata: { contentType: f.type } });
    keys.push({ key, mime: f.type, position: i });
  }
  await env.BUDDY_DB.batch([
    env.BUDDY_DB.prepare('INSERT INTO ideas (id, author, lane, status, parent, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, me, lane, status, parent, title, body, now),
    ...keys.map((k) => env.BUDDY_DB.prepare('INSERT INTO images (key, idea, mime, position) VALUES (?, ?, ?, ?)').bind(k.key, id, k.mime, k.position)),
  ]);
  return json({ id, author: me, lane, status, parent, title, body, created_at: now, images: keys.map((k) => k.key) }, 201);
}
