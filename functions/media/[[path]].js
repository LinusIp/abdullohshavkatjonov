import { requireBinding, handle, HttpError } from '../../cloudflare/lib/http.js';

// GET /media/<file>: serves an uploaded image from R2 (stored under "media/<file>"),
// with long caching, ETags and Range support.
export const onRequestGet = handle(async ({ request, env }) => {
  const bucket = requireBinding(env, 'MEDIA', 'Image storage (R2 binding "MEDIA")');
  let name;
  try { name = decodeURIComponent(new URL(request.url).pathname.slice('/media/'.length)); }
  catch { throw new HttpError(404, 'Not found.'); }
  if (!name || name.includes('..')) throw new HttpError(404, 'Not found.');
  const key = 'media/' + name;

  const range = parseRange(request.headers.get('range'));
  const object = await bucket.get(key, {
    range: range || undefined,
    onlyIf: request.headers.has('if-none-match') ? { etagDoesNotMatch: stripQuotes(request.headers.get('if-none-match')) } : undefined
  });
  if (object === null) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  if (!('body' in object) || !object.body) return new Response(null, { status: 304, headers });

  if (range && object.range) {
    const start = object.range.offset ?? 0;
    const length = object.range.length ?? (object.size - start);
    headers.set('content-range', `bytes ${start}-${start + length - 1}/${object.size}`);
    headers.set('content-length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('content-length', String(object.size));
  return new Response(object.body, { headers });
});

function stripQuotes(v) { return v.replace(/^W\//, '').replace(/"/g, ''); }

function parseRange(header) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') return { suffix: Number(m[2]) };
  const offset = Number(m[1]);
  return m[2] === '' ? { offset } : { offset, length: Number(m[2]) - offset + 1 };
}
