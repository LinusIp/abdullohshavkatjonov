// Shared helpers for the Buddy board: sessions (HMAC-signed cookies), password checks, JSON replies.
const enc = new TextEncoder();
const COOKIE = 'buddy_session';
const SESSION_DAYS = 30;

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

export const fail = (status, message) => json({ error: message }, status);

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));

/** Constant-time comparison of two equal-length strings. */
export function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: 100000 }, key, 256);
  return hex(bits);
}

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

export async function sessionCookie(env, name) {
  const expires = Date.now() + SESSION_DAYS * 86400000;
  const value = name + '.' + expires + '.' + (await hmac(env.BUDDY_SESSION_SECRET, name + '.' + expires));
  return COOKIE + '=' + value + '; Path=/buddy; HttpOnly; Secure; SameSite=Lax; Max-Age=' + SESSION_DAYS * 86400;
}

export const clearCookie = () => COOKIE + '=; Path=/buddy; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

/** The signed-in user's name, or null. */
export async function currentUser(request, env) {
  if (!env.BUDDY_SESSION_SECRET) return null;
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-z]+)\\.(\\d+)\\.([0-9a-f]{64})'));
  if (!m) return null;
  const [, name, expires, sig] = m;
  if (Number(expires) < Date.now()) return null;
  if (!same(sig, await hmac(env.BUDDY_SESSION_SECRET, name + '.' + expires))) return null;
  const user = await env.BUDDY_DB.prepare('SELECT name FROM users WHERE name = ?').bind(name).first();
  return user ? name : null;
}

/** Writes must come from this site: a browser always sends Origin on POST and DELETE. */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return origin !== null && origin === new URL(request.url).origin;
}
