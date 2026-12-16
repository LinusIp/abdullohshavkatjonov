import { currentUser, fail, json, sameOrigin } from '../_lib.js';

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
