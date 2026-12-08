import { json, handle, readJson, HttpError } from '../../../cloudflare/lib/http.js';
import { listDir, readFile, commit } from '../../../cloudflare/lib/github.js';

// GET  /api/admin/content?dir=_posts      every file in a folder, with its text
// GET  /api/admin/content?path=_data/bio.yml
// POST /api/admin/content { message, files: [{ path, text } | { path, base64 }], remove: [path] }
export const onRequestGet = handle(async ({ request, env }) => {
  const url = new URL(request.url);
  if (url.searchParams.has('dir')) return json({ files: await listDir(env, url.searchParams.get('dir')) });
  if (url.searchParams.has('path')) return json(await readFile(env, url.searchParams.get('path')));
  throw new HttpError(400, 'Give dir or path.');
});

export const onRequestPost = handle(async ({ request, env }) => {
  // Images are sent base64-encoded inside the JSON, so allow up to ~30 MB.
  const body = await readJson(request, 30 * 1024 * 1024);
  const message = String(body.message || 'Update site content').slice(0, 200);
  const files = Array.isArray(body.files) ? body.files : [];
  const remove = Array.isArray(body.remove) ? body.remove : [];
  for (const f of files) {
    if (!f || typeof f.path !== 'string' || (typeof f.text !== 'string' && typeof f.base64 !== 'string')) {
      throw new HttpError(400, 'Each file needs a path and text or base64.');
    }
  }
  const result = await commit(env, `${message} (via admin)`, files, remove);
  return json({ ok: true, commit: result.sha });
});
