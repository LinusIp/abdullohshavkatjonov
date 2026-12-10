import { json } from '../../../cloudflare/lib/http.js';

// What is connected, so the admin can show setup hints instead of errors.
export const onRequestGet = ({ env }) => json({
  signedIn: true,
  database: Boolean(env.DB),
  images: Boolean(env.MEDIA),
  rebuild: Boolean(env.DEPLOY_HOOK_URL),
  videos: Boolean(env.STREAM_ACCOUNT_ID && env.STREAM_API_TOKEN),
  turnstile: Boolean(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY)
});
