import { json, handle, readJson, HttpError } from '../../../cloudflare/lib/http.js';
import { db } from '../../../cloudflare/lib/db.js';

// GET  /api/admin/comments?status=pending|approved
// POST /api/admin/comments { ids: [..], action: "approve" | "hide" | "delete" }
export const onRequestGet = handle(async ({ request, env }) => {
  const status = new URL(request.url).searchParams.get('status') === 'approved' ? 'approved' : 'pending';
  const d1 = await db(env);
  const [rows, counts] = await d1.batch([
    d1.prepare(`SELECT id, item, name, body, rating, status, created_at FROM comments
                WHERE status = ? ORDER BY created_at DESC LIMIT 300`).bind(status),
    d1.prepare(`SELECT status, COUNT(*) AS n FROM comments GROUP BY status`)
  ]);
  const totals = { pending: 0, approved: 0 };
  counts.results.forEach((r) => { totals[r.status] = r.n; });
  return json({ comments: rows.results, totals });
});

export const onRequestPost = handle(async ({ request, env }) => {
  const { ids, action } = await readJson(request, 32 * 1024);
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger).slice(0, 300);
  if (!list.length) throw new HttpError(400, 'No comments chosen.');
  const d1 = await db(env);
  const marks = list.map(() => '?').join(',');
  if (action === 'approve' || action === 'hide') {
    await d1.prepare(`UPDATE comments SET status = ? WHERE id IN (${marks})`)
      .bind(action === 'approve' ? 'approved' : 'pending', ...list).run();
  } else if (action === 'delete') {
    await d1.prepare(`DELETE FROM comments WHERE id IN (${marks})`).bind(...list).run();
  } else {
    throw new HttpError(400, 'Unknown action.');
  }
  return json({ ok: true });
});
