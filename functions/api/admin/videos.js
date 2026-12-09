import { json, handle, readJson, HttpError } from '../../../cloudflare/lib/http.js';
import { startUpload, getVideo, listVideos, deleteVideo } from '../../../cloudflare/lib/stream.js';

// Videos live in Cloudflare Stream.
//   GET    /api/admin/videos               -> every video, newest first
//   GET    /api/admin/videos?uid=          -> one video (to watch processing)
//   POST   /api/admin/videos { name, size, seconds } -> { uploadUrl, uid }; the browser
//          then sends the file to uploadUrl itself (tus, resumable), not through this API
//   DELETE /api/admin/videos?uid=
const UID = /^[a-f0-9]{32}$/;
function checkUid(uid) {
  if (!UID.test(uid || '')) throw new HttpError(400, 'Unknown video.');
  return uid;
}

export const onRequestGet = handle(async ({ request, env }) => {
  const uid = new URL(request.url).searchParams.get('uid');
  if (uid) return json({ video: await getVideo(env, checkUid(uid)) });
  return json({ videos: await listVideos(env) });
});

export const onRequestPost = handle(async ({ request, env }) => {
  const body = await readJson(request, 4096);
  return json(await startUpload(env, body));
});

export const onRequestDelete = handle(async ({ request, env }) => {
  await deleteVideo(env, checkUid(new URL(request.url).searchParams.get('uid')));
  return json({ ok: true });
});
