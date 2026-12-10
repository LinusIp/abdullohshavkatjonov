import { json, handle, fail } from '../../../cloudflare/lib/http.js';
import { allText } from '../../../cloudflare/lib/content.js';

// GET /api/build/export   (Authorization: Bearer <BUILD_TOKEN>)
// Used only by the Pages build (cloudflare/build/pull-content.mjs) to fetch the content.
export const onRequestGet = handle(async ({ request, env }) => {
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.BUILD_TOKEN || given.length !== env.BUILD_TOKEN.length) return fail(401, 'Not allowed.');
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ env.BUILD_TOKEN.charCodeAt(i);
  if (diff) return fail(401, 'Not allowed.');
  return json({ files: await allText(env) });
});
