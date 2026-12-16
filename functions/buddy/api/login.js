import { clearCookie, fail, hashPassword, json, same, sameOrigin, sessionCookie } from './_lib.js';

const WINDOW = 15 * 60 * 1000;
const MAX_FAILURES = 10;

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return fail(403, 'Wrong origin.');
  let body;
  try { body = await request.json(); } catch { return fail(400, 'Send name and password.'); }
  const name = String(body.name || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[a-z]{1,20}$/.test(name) || !password) return fail(400, 'Send name and password.');

  const since = Date.now() - WINDOW;
  await env.BUDDY_DB.prepare('DELETE FROM login_failures WHERE at < ?').bind(since).run();
  const { n } = await env.BUDDY_DB.prepare('SELECT COUNT(*) AS n FROM login_failures WHERE name = ?').bind(name).first();
  if (n >= MAX_FAILURES) return fail(429, 'Too many tries. Wait 15 minutes and try again.');

  const user = await env.BUDDY_DB.prepare('SELECT name, salt, hash FROM users WHERE name = ?').bind(name).first();
  const ok = user && same(await hashPassword(password, user.salt), user.hash);
  if (!ok) {
    await env.BUDDY_DB.prepare('INSERT INTO login_failures (name, at) VALUES (?, ?)').bind(name, Date.now()).run();
    return fail(401, 'Wrong name or password.');
  }
  return json({ name }, 200, { 'set-cookie': await sessionCookie(env, name) });
}

export const onRequestDelete = ({ request }) =>
  sameOrigin(request) ? json({ ok: true }, 200, { 'set-cookie': clearCookie() }) : fail(403, 'Wrong origin.');
