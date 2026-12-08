import { fail, handle } from '../../../cloudflare/lib/http.js';
import { isAdmin } from '../../../cloudflare/lib/auth.js';

// Every /api/admin/* route except sign-in needs the admin session cookie.
// Changes also need the X-Admin header, which other sites cannot send (CSRF guard).
export const onRequest = handle(async (context) => {
  const { request, env } = context;
  const path = new URL(request.url).pathname;
  if (path === '/api/admin/login') return context.next();
  if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('x-admin') !== '1') {
    return fail(403, 'Missing X-Admin header.');
  }
  if (!(await isAdmin(request, env))) return fail(401, 'Please sign in.');
  return context.next();
});
