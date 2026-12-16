import { currentUser, fail } from '../_lib.js';

/** An idea's image, for signed-in users only. Only the four raster types are ever stored, never SVG. */
export async function onRequestGet({ request, env, params }) {
  if (!(await currentUser(request, env))) return fail(401, 'Not signed in.');
  const key = (params.key || []).join('/');
  if (!/^[0-9a-f-]{36}\/\d+\.(png|jpg|webp|gif)$/.test(key)) return fail(404, 'No such image.');
  const obj = await env.BUDDY_MEDIA.get(key);
  if (!obj) return fail(404, 'No such image.');
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  });
}
