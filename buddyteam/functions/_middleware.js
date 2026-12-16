// Security headers for every buddyteam page, asset and API reply. The board renders user text with textContent only;
// the CSP is a second line of defence.
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow',
};
const PAGE_CSP = "default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export async function onRequest({ next }) {
  const res = await next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
  if (!out.headers.has('content-security-policy')) out.headers.set('content-security-policy', PAGE_CSP);
  return out;
}
