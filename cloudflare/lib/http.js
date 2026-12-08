// Small helpers shared by every Pages Function.

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });
}

export function fail(status, message) {
  return json({ error: message }, status);
}

export async function readJson(request, maxBytes = 64 * 1024) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'Request is too large.');
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Request is too large.');
  try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'Request body is not valid JSON.'); }
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Turns thrown HttpErrors into JSON responses; anything else is a 500.
export function handle(fn) {
  return async (context) => {
    try {
      return await fn(context);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.message);
      console.error(err && err.stack || err);
      return fail(500, 'Something went wrong on the server.');
    }
  };
}

export function requireBinding(env, name, label) {
  if (!env[name]) throw new HttpError(503, `${label} is not connected yet. See docs/cloudflare.md.`);
  return env[name];
}

const enc = new TextEncoder();

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// A per-site salted hash of the visitor's IP, so raw addresses are never stored.
export async function ipHash(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  return (await sha256Hex(`${env.SESSION_SECRET || 'site'}|${ip}`)).slice(0, 32);
}

// Item ids look like post:/2026/11/14/numpy.html or photo:2026-12-04-084537.
const ITEM_RE = /^(post|photo|video|project):[A-Za-z0-9._~\-/%]{1,180}$/;
export function checkItem(id) {
  if (typeof id !== 'string' || !ITEM_RE.test(id)) throw new HttpError(400, 'Unknown item.');
  return id;
}
