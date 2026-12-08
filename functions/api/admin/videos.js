import { json, handle, readJson, requireBinding, HttpError } from '../../../cloudflare/lib/http.js';

// Video uploads to R2 in parts, so files of several GB work.
//   POST   /api/admin/videos { action: "start", name, type }        -> { key, uploadId }
//   PUT    /api/admin/videos?key=&uploadId=&part=N   (raw bytes)     -> { partNumber, etag }
//   POST   /api/admin/videos { action: "finish", key, uploadId, parts } -> { key, url, size }
//   POST   /api/admin/videos { action: "abort", key, uploadId }
//   GET    /api/admin/videos                                         -> stored videos
//   DELETE /api/admin/videos?key=
const PREFIX = 'videos/';
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg' };
const PART_MAX = 95 * 1024 * 1024; // Workers accept request bodies up to 100 MB

function bucket(env) { return requireBinding(env, 'MEDIA', 'Video storage (R2 binding "MEDIA")'); }
function checkKey(key) {
  if (typeof key !== 'string' || !key.startsWith(PREFIX) || key.includes('..') || key.length > 200) throw new HttpError(400, 'Unknown video.');
  return key;
}

export const onRequestGet = handle(async ({ env }) => {
  const list = await bucket(env).list({ prefix: PREFIX, limit: 1000, include: ['httpMetadata'] });
  return json({
    videos: list.objects
      .map((o) => ({ key: o.key, url: `/media/${o.key}`, size: o.size, uploaded: o.uploaded }))
      .sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)))
  });
});

export const onRequestPost = handle(async ({ request, env }) => {
  const b = bucket(env);
  const body = await readJson(request, 256 * 1024);
  if (body.action === 'start') {
    const raw = String(body.name || 'video.mp4');
    const ext = (raw.split('.').pop() || '').toLowerCase();
    if (!TYPES[ext]) throw new HttpError(400, 'Use an MP4, MOV, WebM or OGV video.');
    const base = raw.slice(0, -(ext.length + 1)).toLowerCase().normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video';
    const stamp = new Date().toISOString().slice(0, 10);
    const key = `${PREFIX}${stamp}-${crypto.randomUUID().slice(0, 8)}-${base}.${ext}`;
    const upload = await b.createMultipartUpload(key, { httpMetadata: { contentType: TYPES[ext] } });
    return json({ key, uploadId: upload.uploadId, partSize: 50 * 1024 * 1024 });
  }
  if (body.action === 'finish') {
    const key = checkKey(body.key);
    const parts = (body.parts || []).map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) }));
    if (!parts.length) throw new HttpError(400, 'No parts uploaded.');
    const obj = await b.resumeMultipartUpload(key, String(body.uploadId)).complete(parts);
    return json({ key, url: `/media/${key}`, size: obj.size });
  }
  if (body.action === 'abort') {
    await b.resumeMultipartUpload(checkKey(body.key), String(body.uploadId)).abort();
    return json({ ok: true });
  }
  throw new HttpError(400, 'Unknown action.');
});

export const onRequestPut = handle(async ({ request, env }) => {
  const url = new URL(request.url);
  const key = checkKey(url.searchParams.get('key'));
  const part = Number(url.searchParams.get('part'));
  if (!Number.isInteger(part) || part < 1 || part > 10000) throw new HttpError(400, 'Bad part number.');
  const len = Number(request.headers.get('content-length') || 0);
  if (!len || len > PART_MAX) throw new HttpError(413, 'Each part must be under 95 MB.');
  const upload = bucket(env).resumeMultipartUpload(key, url.searchParams.get('uploadId'));
  const uploaded = await upload.uploadPart(part, request.body);
  return json({ partNumber: uploaded.partNumber, etag: uploaded.etag });
});

export const onRequestDelete = handle(async ({ request, env }) => {
  const key = checkKey(new URL(request.url).searchParams.get('key'));
  await bucket(env).delete(key);
  return json({ ok: true });
});
