import { json, handle, checkItem } from '../../cloudflare/lib/http.js';
import { db } from '../../cloudflare/lib/db.js';

// GET /api/thread?id=post:/2026/11/14/numpy.html&visitor=<id>
// Likes, approved comments and the average star rating for one item.
export const onRequestGet = handle(async ({ request, env }) => {
  const url = new URL(request.url);
  const item = checkItem(url.searchParams.get('id'));
  const visitor = (url.searchParams.get('visitor') || '').slice(0, 64);
  const d1 = await db(env);
  const [likes, liked, comments, rating] = await d1.batch([
    d1.prepare('SELECT COUNT(*) AS n FROM likes WHERE item = ?').bind(item),
    d1.prepare('SELECT 1 AS y FROM likes WHERE item = ? AND visitor = ?').bind(item, visitor),
    d1.prepare(`SELECT id, name, body, rating, created_at FROM comments
                WHERE item = ? AND status = 'approved' ORDER BY created_at ASC LIMIT 500`).bind(item),
    d1.prepare(`SELECT AVG(rating) AS avg, COUNT(rating) AS n FROM comments
                WHERE item = ? AND status = 'approved' AND rating IS NOT NULL`).bind(item)
  ]);
  const r = rating.results[0];
  return json({
    likes: likes.results[0].n,
    liked: liked.results.length > 0,
    comments: comments.results,
    rating: { average: r.avg ? Math.round(r.avg * 10) / 10 : null, count: r.n }
  });
});
