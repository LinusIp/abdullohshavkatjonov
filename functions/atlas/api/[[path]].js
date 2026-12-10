// /atlas/api/...: the Atlas API (accounts, Account Sync, the assistant), reached through this site's own address.
// Atlas on this site calls here instead of the API's workers.dev address, which some networks block.
const UPSTREAM = 'https://atlas-api.250399-103.workers.dev';

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const target = UPSTREAM + url.pathname.slice('/atlas/api'.length) + url.search;
  const headers = new Headers();
  for (const name of ['authorization', 'content-type', 'accept', 'origin', 'x-github-api-version', 'if-none-match']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // The visitor's address, for the API's per-network guest limit; the shared secret proves it came from here.
  if (env.ATLAS_PROXY_SECRET) {
    headers.set('x-atlas-proxy', env.ATLAS_PROXY_SECRET);
    headers.set('x-atlas-client-ip', request.headers.get('cf-connecting-ip') ?? '');
  }
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer();
  const upstream = await fetch(target, { method: request.method, headers, body, redirect: 'manual' });
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: upstream.headers });
}
