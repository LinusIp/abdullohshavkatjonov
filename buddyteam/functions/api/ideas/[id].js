import { currentUser, fail, json, sameOrigin } from '../_lib.js';
import { BRANCH_OWNER, STATUSES } from './index.js';

/** Delete one of your own ideas and its images. Ideas branched from it keep their place. */
/**
 * Delete. Everyone can delete their own ideas; Abdulloh can delete any idea and any big branch. Deleting a big branch
 * also deletes every idea inside it and their images. Ideas that built on a deleted idea keep their place.
 */
export async function onRequestDelete({ request, env, params }) {
  if (!sameOrigin(request)) return fail(403, 'Wrong origin.');
  const me = await currentUser(request, env);
  if (!me) return fail(401, 'Not signed in.');
  const idea = await env.BUDDY_DB.prepare('SELECT author, kind FROM ideas WHERE id = ?').bind(params.id).first();
  if (!idea) return fail(404, 'No such idea.');
  if (idea.kind === 'topic' && me !== BRANCH_OWNER) return fail(403, 'Only Abdulloh can delete a big branch.');
  if (idea.kind !== 'topic' && idea.author !== me && me !== BRANCH_OWNER) return fail(403, 'You can only delete your own ideas.');
  const ids = [params.id];
  if (idea.kind === 'topic') {
    const { results } = await env.BUDDY_DB.prepare('SELECT id FROM ideas WHERE branch = ?').bind(params.id).all();
    ids.push(...results.map((r) => r.id));
  }
  const marks = ids.map(() => '?').join(',');
  const { results: images } = await env.BUDDY_DB.prepare('SELECT key FROM images WHERE idea IN (' + marks + ')').bind(...ids).all();
  for (let i = 0; i < images.length; i += 1000) await env.BUDDY_MEDIA.delete(images.slice(i, i + 1000).map((r) => r.key));
  await env.BUDDY_DB.batch([
    env.BUDDY_DB.prepare('UPDATE ideas SET parent = NULL WHERE parent IN (' + marks + ')').bind(...ids),
    env.BUDDY_DB.prepare('DELETE FROM images WHERE idea IN (' + marks + ')').bind(...ids),
    env.BUDDY_DB.prepare('DELETE FROM ideas WHERE id IN (' + marks + ')').bind(...ids),
  ]);
  return json({ ok: true, deleted: ids.length });
}

/** Any member can move an idea between Draft, Pending and Review; only Abdulloh merges or un-merges. */
export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return fail(403, 'Wrong origin.');
  const me = await currentUser(request, env);
  if (!me) return fail(401, 'Not signed in.');
  let body;
  try { body = await request.json(); } catch { return fail(400, 'Send a status.'); }
  const status = String(body.status || '');
  if (!STATUSES.includes(status)) return fail(400, 'Status must be Draft, Pending, Review or Merged.');
  const idea = await env.BUDDY_DB.prepare('SELECT author, kind, status FROM ideas WHERE id = ?').bind(params.id).first();
  if (!idea) return fail(404, 'No such idea.');
  if (idea.kind === 'topic') return fail(400, 'Big branches have no status; set it on the ideas inside.');
  // Merging, and undoing a merge, is Abdulloh's call.
  if ((status === 'merged' || idea.status === 'merged') && me !== BRANCH_OWNER) return fail(403, 'Only Abdulloh merges ideas.');
  const lane = status === 'merged' ? 'main' : idea.author;
  await env.BUDDY_DB.prepare('UPDATE ideas SET status = ?, lane = ? WHERE id = ?').bind(status, lane, params.id).run();
  return json({ ok: true, status, lane });
}
