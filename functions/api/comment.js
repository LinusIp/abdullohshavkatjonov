import { json, handle, readJson, checkItem, ipHash, HttpError } from '../../cloudflare/lib/http.js';
import { db } from '../../cloudflare/lib/db.js';

// POST /api/comment { id, name, body, rating?, website (honeypot), turnstile? }
// New comments wait for approval in the admin panel.
export const onRequestPost = handle(async ({ request, env }) => {
  const input = await readJson(request, 16 * 1024);
  const item = checkItem(input.id);
  if (input.website) return json({ status: 'pending' }); // bots fill the hidden field

  const name = String(input.name || '').trim().replace(/\s+/g, ' ');
  const text = String(input.body || '').trim().replace(/\r\n/g, '\n');
  const rating = input.rating == null || input.rating === '' ? null : Number(input.rating);
  if (name.length < 1 || name.length > 60) throw new HttpError(400, 'Please enter a name (up to 60 characters).');
  if (text.length < 2 || text.length > 2000) throw new HttpError(400, 'Comments can be 2 to 2,000 characters long.');
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new HttpError(400, 'Rating must be 1 to 5 stars.');

  if (env.TURNSTILE_SECRET) {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET);
    form.append('response', String(input.turnstile || ''));
    form.append('remoteip', request.headers.get('cf-connecting-ip') || '');
    const check = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })).json();
    if (!check.success) throw new HttpError(400, 'Please complete the "I am human" check and try again.');
  }

  const d1 = await db(env);
  const who = await ipHash(request, env);
  const { n } = await d1.prepare(`SELECT COUNT(*) AS n FROM comments WHERE ip_hash = ?
    AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-10 minutes')`).bind(who).first();
  if (n >= 5) throw new HttpError(429, 'You have sent several comments in a row. Please wait a few minutes.');

  await d1.prepare('INSERT INTO comments (item, name, body, rating, status, ip_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(item, name, text, rating, 'pending', who).run();
  return json({ status: 'pending' }, 201);
});
