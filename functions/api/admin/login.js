import { json, handle, readJson, fail } from '../../../cloudflare/lib/http.js';
import { login } from '../../../cloudflare/lib/auth.js';

export const onRequestPost = handle(async ({ request, env }) => {
  if (request.headers.get('x-admin') !== '1') return fail(403, 'Missing X-Admin header.');
  const { password } = await readJson(request, 2048);
  const cookie = await login(request, env, password);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
});
