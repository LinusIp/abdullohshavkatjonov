// Admin sign-in: one password (ADMIN_PASSWORD) and a signed, HttpOnly session
// cookie (signed with SESSION_SECRET). Both are set in the Cloudflare dashboard.
import { HttpError, ipHash } from './http.js';
import { db } from './db.js';

const COOKIE = 'admin_session';
const SESSION_DAYS = 14;
const enc = new TextEncoder();

function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function secrets(env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    throw new HttpError(503, 'The admin password is not set up yet. Add ADMIN_PASSWORD and SESSION_SECRET in Cloudflare (see docs/cloudflare.md).');
  }
  if (env.SESSION_SECRET.length < 32) throw new HttpError(503, 'SESSION_SECRET must be at least 32 characters.');
  return { password: env.ADMIN_PASSWORD, secret: env.SESSION_SECRET };
}

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

export async function isAdmin(request, env) {
  const { secret } = secrets(env);
  const raw = readCookie(request, COOKIE);
  if (!raw) return false;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return false;
  if (!timingSafeEqual(sig, await hmac(secret, payload))) return false;
  const exp = Number(payload);
  return Number.isFinite(exp) && exp > Date.now();
}

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;

export async function login(request, env, password) {
  const { password: real, secret } = secrets(env);
  const d1 = await db(env);
  const who = await ipHash(request, env);
  const since = Date.now() - WINDOW_MS;
  const { n } = await d1.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip_hash = ? AND at > ?').bind(who, since).first();
  if (n >= MAX_FAILS) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes and try again.');

  // Compare HMACs of both values so the comparison time does not depend on the password.
  const ok = typeof password === 'string' && timingSafeEqual(await hmac(secret, password), await hmac(secret, real));
  if (!ok) {
    await d1.batch([
      d1.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)').bind(who, Date.now()),
      d1.prepare('DELETE FROM login_attempts WHERE at < ?').bind(Date.now() - 24 * 3600 * 1000)
    ]);
    throw new HttpError(401, 'Wrong password.');
  }
  await d1.prepare('DELETE FROM login_attempts WHERE ip_hash = ?').bind(who).run();
  const payload = String(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  return sessionCookie(request, `${payload}.${await hmac(secret, payload)}`, SESSION_DAYS * 24 * 3600);
}

export function logoutCookie(request) {
  return sessionCookie(request, '', 0);
}

function sessionCookie(request, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
