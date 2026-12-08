import { json } from '../../../cloudflare/lib/http.js';
import { logoutCookie } from '../../../cloudflare/lib/auth.js';

export const onRequestPost = ({ request }) => json({ ok: true }, 200, { 'set-cookie': logoutCookie(request) });
