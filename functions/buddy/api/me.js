import { currentUser, fail, json } from './_lib.js';

export async function onRequestGet({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return fail(401, 'Not signed in.');
  const { results } = await env.BUDDY_DB.prepare('SELECT name, display, color FROM users ORDER BY position').all();
  return json({ me, users: results });
}
