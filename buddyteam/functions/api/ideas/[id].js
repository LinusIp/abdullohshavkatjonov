import { currentUser, fail, json, sameOrigin } from '../_lib.js';
import { STATUSES } from './index.js';

/** Delete one of your own ideas and its images. Ideas branched from it keep their place. */
export async function onRequestDelete({ request, env, params }) {
  if (!sameOrigin(request)) return fail(403, 'Wrong origin.');
  const me = await currentUser(request, env);
  if (!me) return fail(401, 'Not signed in.');
  const idea = await env.BUDDY_DB.prepare('SELECT author FROM ideas WHERE id = ?').bind(params.id).first();
  if (!idea) return fail(404, 'No such idea.');
  if (idea.author !== me) return fail(403, 'You can only delete your own ideas.');
  const { results } = await env.BUDDY_DB.prepare('SELECT key FROM images WHERE idea = ?').bind(params.id).all();
  if (results.length) await env.BUDDY_MEDIA.delete(results.map((r) => r.key));
  await env.BUDDY_DB.batch([
    env.BUDDY_DB.prepare('UPDATE ideas SET parent = NULL WHERE parent = ?').bind(params.id),
    env.BUDDY_DB.prepare('DELETE FROM images WHERE idea = ?').bind(params.id),
    env.BUDDY_DB.prepare('DELETE FROM ideas WHERE id = ?').bind(params.id),
  ]);
  return json({ ok: true });
}

/** Any member can move an idea through Draft, Pending, Review and Merged; Merged puts it on Main. */
export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return fail(403, 'Wrong origin.');
  if (!(await currentUser(request, env))) return fail(401, 'Not signed in.');
  let body;
  try { body = await request.json(); } catch { return fail(400, 'Send a status.'); }
  const status = String(body.status || '');
  if (!STATUSES.includes(status)) return fail(400, 'Status must be Draft, Pending, Review or Merged.');
  const idea = await env.BUDDY_DB.prepare('SELECT author FROM ideas WHERE id = ?').bind(params.id).first();
  if (!idea) return fail(404, 'No such idea.');
  const lane = status === 'merged' ? 'main' : idea.author;
  await env.BUDDY_DB.prepare('UPDATE ideas SET status = ?, lane = ? WHERE id = ?').bind(status, lane, params.id).run();
  return json({ ok: true, status, lane });
}
