import { json } from '../../../cloudflare/lib/http.js';

// What is connected, so the admin can show setup hints instead of errors.
export const onRequestGet = ({ env }) => json({
  signedIn: true,
  github: Boolean(env.GITHUB_TOKEN && env.GITHUB_REPO),
  repo: env.GITHUB_REPO || null,
  branch: env.GITHUB_BRANCH || 'main',
  database: Boolean(env.DB),
  videos: Boolean(env.STREAM_ACCOUNT_ID && env.STREAM_API_TOKEN),
  turnstile: Boolean(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY)
});
