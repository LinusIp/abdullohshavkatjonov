import { json, handle, readJson, checkItem, ipHash, HttpError } from '../../cloudflare/lib/http.js';
import { db } from '../../cloudflare/lib/db.js';

// POST /api/like { id, visitor, like: true|false }
// visitor is a random id the browser keeps, so a visitor can like an item once.
export const onRequestPost = handle(async ({ request, env }) => {
  const body = await readJson(request, 2048);
  const item = checkItem(body.id);
  const visitor = String(body.visitor || '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(visitor)) throw new HttpError(400, 'Missing visitor id.');
  const d1 = await db(env);
  const who = await ipHash(request, env);
  if (body.like === false) {
    await d1.prepare('DELETE FROM likes WHERE item = ? AND visitor = ?').bind(item, visitor).run();
  } else {
    // A loose cap per network so one script cannot pile up thousands of likes.
    const { n } = await d1.prepare(`SELECT COUNT(*) AS n FROM likes WHERE ip_hash = ?
      AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 hour')`).bind(who).first();
    if (n >= 300) throw new HttpError(429, 'Too many likes from your network. Try again later.');
    await d1.prepare('INSERT OR IGNORE INTO likes (item, visitor, ip_hash) VALUES (?, ?, ?)').bind(item, visitor, who).run();
  }
  const { n } = await d1.prepare('SELECT COUNT(*) AS n FROM likes WHERE item = ?').bind(item).first();
  return json({ likes: n, liked: body.like !== false });
});
