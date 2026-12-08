import { json } from '../../cloudflare/lib/http.js';

// Public settings the site's scripts need. Everything here is safe to show.
export const onRequestGet = ({ env }) =>
  json({ turnstileSiteKey: env.TURNSTILE_SITE_KEY || null, comments: Boolean(env.DB) });
