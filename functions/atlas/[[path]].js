// /atlas/...: the Atlas roadmap app (github.com/LinusIp/5_year_roadmap), built by its own Cloudflare Pages
// project and served here, on this site's address. Atlas uses relative paths, so it works under /atlas/ as is.
const UPSTREAM = 'https://atlas-roadmap.pages.dev';

export async function onRequest({ request }) {
  const url = new URL(request.url);
  // Atlas's files are relative to the folder, so the address must end in a slash.
  if (url.pathname === '/atlas') return Response.redirect(url.origin + '/atlas/' + url.search, 301);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

  // Cloudflare Pages redirects /index.html to /. Atlas's service worker caches index.html for offline use, and a
  // cached redirect cannot answer a page load (the browser shows ERR_FAILED), so ask for "/" and answer 200.
  const rest = url.pathname.slice('/atlas'.length).replace(/(^|\/)index\.html$/, '$1') || '/';
  const target = UPSTREAM + rest + url.search;
  const headers = new Headers(request.headers);
  headers.delete('cookie');
  const upstream = await fetch(target, { method: request.method, headers, redirect: 'manual' });

  const out = new Headers(upstream.headers);
  // A redirect from Atlas's host points back under /atlas/ on this site.
  const location = out.get('location');
  if (location) {
    const next = new URL(location, UPSTREAM);
    if (next.origin === UPSTREAM) out.set('location', '/atlas' + next.pathname + next.search);
  }
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}
