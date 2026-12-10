import { json, handle, readJson, HttpError } from '../../../cloudflare/lib/http.js';
import { listDir, readFile, save, allText } from '../../../cloudflare/lib/content.js';

// GET  /api/admin/content?dir=_posts      every file in a folder, with its text
// GET  /api/admin/content?path=_data/bio.yml
// GET  /api/admin/content?backup=1         everything, as one download
// POST /api/admin/content { files: [{ path, text } | { path, base64 }], remove: [path] }
export const onRequestGet = handle(async ({ request, env }) => {
  const url = new URL(request.url);
  if (url.searchParams.has('dir')) return json({ files: await listDir(env, url.searchParams.get('dir')) });
  if (url.searchParams.has('path')) return json(await readFile(env, url.searchParams.get('path')));
  if (url.searchParams.has('backup')) {
    const stamp = new Date().toISOString().slice(0, 10);
    return json({ exported: new Date().toISOString(), files: await allText(env) }, 200,
      { 'content-disposition': `attachment; filename="site-backup-${stamp}.json"` });
  }
  throw new HttpError(400, 'Give dir, path or backup.');
});

export const onRequestPost = handle(async ({ request, env }) => {
  // Images are sent base64-encoded inside the JSON, so allow up to ~30 MB.
  const body = await readJson(request, 30 * 1024 * 1024);
  const files = Array.isArray(body.files) ? body.files : [];
  const remove = Array.isArray(body.remove) ? body.remove : [];
  for (const f of files) {
    if (!f || typeof f.path !== 'string' || (typeof f.text !== 'string' && typeof f.base64 !== 'string')) {
      throw new HttpError(400, 'Each file needs a path and text or base64.');
    }
  }
  const result = await save(env, files, remove);
  return json({ ok: true, ...result });
});
