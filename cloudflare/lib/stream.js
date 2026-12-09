// Cloudflare Stream: video upload, listing and deletion. Needs STREAM_ACCOUNT_ID
// and STREAM_API_TOKEN (an API token with "Stream: Edit"), both set in the dashboard.
import { HttpError } from './http.js';

export const MAX_SECONDS = 21600; // Stream accepts uploads up to 6 hours long

function config(env) {
  if (!env.STREAM_ACCOUNT_ID || !env.STREAM_API_TOKEN) {
    throw new HttpError(503, 'Cloudflare Stream is not connected yet. Add STREAM_ACCOUNT_ID and STREAM_API_TOKEN (see docs/cloudflare.md).');
  }
  // STREAM_API_URL is only for local testing against a stand-in server.
  return { base: `${env.STREAM_API_URL || 'https://api.cloudflare.com/client/v4'}/accounts/${env.STREAM_ACCOUNT_ID}/stream`, token: env.STREAM_API_TOKEN };
}

async function call(env, path, init = {}) {
  const { base, token } = config(env);
  const res = await fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  if (res.status === 401 || res.status === 403) throw new HttpError(502, 'Cloudflare refused the Stream token. Check STREAM_API_TOKEN has "Stream: Edit".');
  return res;
}

async function result(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const msg = (data.errors && data.errors[0] && data.errors[0].message) || `Stream error ${res.status}`;
    throw new HttpError(res.status === 404 ? 404 : 502, msg);
  }
  return data.result;
}

function b64(text) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s);
}

// The player, thumbnail and watch links all share one base:
// https://customer-<code>.cloudflarestream.com/<uid>
function baseOf(video) {
  const from = (video.preview || '').replace(/\/watch\/?$/, '') ||
    (video.thumbnail || '').replace(/\/thumbnails\/.*$/, '') ||
    ((video.playback && video.playback.hls) || '').replace(/\/manifest\/.*$/, '');
  return from || null;
}

export function describe(video) {
  const base = baseOf(video);
  const state = (video.status && video.status.state) || 'unknown';
  return {
    uid: video.uid,
    name: (video.meta && video.meta.name) || video.uid,
    url: base ? `${base}/iframe` : null,            // what posts and the gallery store
    thumbnail: base ? `${base}/thumbnails/thumbnail.jpg?time=1s&height=360` : null,
    ready: Boolean(video.readyToStream),
    state,                                           // pendingupload, downloading, queued, inprogress, ready, error
    progress: video.status && video.status.pctComplete ? Number(video.status.pctComplete) : null,
    error: state === 'error' ? (video.status.errorReasonText || 'Stream could not process this video.') : null,
    duration: video.duration > 0 ? video.duration : null,
    size: video.size || null,
    created: video.created || null
  };
}

// Starts a resumable (tus) upload that the browser sends straight to Stream.
export async function startUpload(env, { name, size, seconds }) {
  const length = Number(size);
  if (!Number.isFinite(length) || length <= 0) throw new HttpError(400, 'Missing file size.');
  if (length > 30 * 1024 ** 3) throw new HttpError(400, 'Stream accepts files up to 30 GB.');
  // Stream reserves the maximum duration from your minutes until the upload finishes,
  // so ask for the real length plus a little, not the full 6 hours.
  const known = Number(seconds);
  const max = Math.min(MAX_SECONDS, Number.isFinite(known) && known > 0 ? Math.ceil(known) + 120 : 3600);
  const meta = [`name ${b64(String(name || 'video').slice(0, 200))}`, `maxDurationSeconds ${b64(String(max))}`];
  const res = await call(env, '?direct_user=true', {
    method: 'POST',
    headers: { 'tus-resumable': '1.0.0', 'upload-length': String(length), 'upload-metadata': meta.join(',') }
  });
  if (res.status !== 201) await result(res); // throws with Stream's message
  const uploadUrl = res.headers.get('location');
  const uid = res.headers.get('stream-media-id');
  if (!uploadUrl || !uid) throw new HttpError(502, 'Stream did not return an upload link.');
  return { uploadUrl, uid, maxSeconds: max };
}

export async function getVideo(env, uid) {
  return describe(await result(await call(env, `/${encodeURIComponent(uid)}`)));
}

export async function listVideos(env) {
  const list = await result(await call(env, '?asc=false&limit=1000'));
  return list.map(describe);
}

export async function deleteVideo(env, uid) {
  const res = await call(env, `/${encodeURIComponent(uid)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) await result(res);
}
