// Runs before Jekyll in the Cloudflare Pages build: downloads the site's content
// (posts, gallery, projects, bio, settings) from the live site's D1 database and
// writes the files Jekyll expects. Images are not downloaded; they are served
// from R2 at /media/.
//
//   BUILD_TOKEN=... node cloudflare/build/pull-content.mjs
//
// CONTENT_SOURCE overrides where to fetch from (default: the production site).
// If the content cannot be fetched the build stops, so an empty site is never published.
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

const SOURCE = process.env.CONTENT_SOURCE || 'https://abdullohshavkatjonov.pages.dev';
const TOKEN = process.env.BUILD_TOKEN;
const ALLOWED = [/^_posts\/[^/]+\.(md|markdown|html)$/, /^_gallery\/[^/]+\.md$/, /^_projects\/[^/]+\.md$/, /^_data\/(bio|settings)\.yml$/];

function stop(message) {
  console.error(`\npull-content: ${message}\n`);
  process.exit(1);
}

if (!TOKEN) stop('BUILD_TOKEN is not set. Add it in the Pages project settings (see docs/cloudflare.md).');

let data;
for (let attempt = 1; ; attempt++) {
  try {
    const res = await fetch(`${SOURCE}/api/build/export`, { headers: { authorization: `Bearer ${TOKEN}` } });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    data = await res.json();
    break;
  } catch (err) {
    if (attempt >= 4) stop(`could not fetch content from ${SOURCE}: ${err.message}`);
    console.log(`pull-content: attempt ${attempt} failed (${err.message}); retrying…`);
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
}

const files = (data.files || []).filter((f) => {
  const ok = typeof f.path === 'string' && !f.path.includes('..') && ALLOWED.some((re) => re.test(f.path));
  if (!ok) console.warn(`pull-content: skipping unexpected path ${f.path}`);
  return ok;
});
if (!files.some((f) => f.path.startsWith('_posts/'))) stop('the content has no posts; refusing to publish an empty site.');

// Start from clean folders so deleted posts and photos disappear from the site.
for (const dir of ['_posts', '_gallery', '_projects']) await rm(dir, { recursive: true, force: true });
for (const f of files) {
  await mkdir(dirname(f.path), { recursive: true });
  await writeFile(f.path, f.text);
}
const count = (dir) => files.filter((f) => f.path.startsWith(dir + '/')).length;
console.log(`pull-content: ${count('_posts')} posts, ${count('_gallery')} photos & videos, ${count('_projects')} projects, ` +
  `${count('_data')} data files from ${SOURCE}`);
