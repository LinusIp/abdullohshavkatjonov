// Reads and writes site content in the GitHub repository, the same files the
// Jekyll build uses. Needs GITHUB_TOKEN (fine-grained, Contents: read and write
// on this one repository) and GITHUB_REPO, e.g. "LinusIp/abdullohshavkatjonov".
import { HttpError } from './http.js';

// Only these parts of the repository can be read or changed from the admin.
const ALLOWED = [/^_posts\/[^/]+\.(md|markdown|html)$/, /^_gallery\/[^/]+\.md$/, /^_projects\/[^/]+\.md$/,
  /^_data\/(bio|settings)\.yml$/, /^assets\/(gallery\/)?[^/]+\.(png|jpe?g|gif|webp|avif|svg)$/i];
const LISTABLE = ['_posts', '_gallery', '_projects'];

export function checkPath(path) {
  if (typeof path !== 'string' || path.includes('..') || path.includes('//') || !ALLOWED.some((re) => re.test(path))) {
    throw new HttpError(400, `This file cannot be edited here: ${String(path).slice(0, 120)}`);
  }
  return path;
}

function config(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    throw new HttpError(503, 'GitHub is not connected yet. Add GITHUB_TOKEN and GITHUB_REPO in Cloudflare (see docs/cloudflare.md).');
  }
  const [owner, name] = env.GITHUB_REPO.split('/');
  return { owner, name, branch: env.GITHUB_BRANCH || 'main', token: env.GITHUB_TOKEN };
}

async function gh(env, path, init = {}) {
  const { token } = config(env);
  // GITHUB_API_URL is only for local testing against a stand-in server.
  const res = await fetch(`${env.GITHUB_API_URL || 'https://api.github.com'}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'site-admin',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers || {})
    }
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new HttpError(res.status === 401 || res.status === 403 ? 502 : res.status === 404 ? 404 : 502,
      res.status === 401 ? 'GitHub refused the token (GITHUB_TOKEN). It may have expired.' :
      res.status === 403 ? 'The GitHub token cannot write to this repository. Check its permissions.' :
      `GitHub error ${res.status}: ${text.slice(0, 200)}`);
    err.githubStatus = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

// Every file in a content folder, with its text, in one GraphQL request.
export async function listDir(env, dir) {
  if (!LISTABLE.includes(dir)) throw new HttpError(400, 'Unknown folder.');
  const { owner, name, branch } = config(env);
  const query = `query($owner: String!, $name: String!, $expr: String!) {
    repository(owner: $owner, name: $name) { object(expression: $expr) {
      ... on Tree { entries { name path type object { ... on Blob { text isBinary } } } } } } }`;
  const data = await gh(env, '/graphql', {
    method: 'POST',
    body: JSON.stringify({ query, variables: { owner, name, expr: `${branch}:${dir}` } })
  });
  if (data.errors) throw new HttpError(502, `GitHub error: ${data.errors[0].message}`);
  const tree = data.data.repository && data.data.repository.object;
  if (!tree) return [];
  return tree.entries
    .filter((e) => e.type === 'blob' && e.object && !e.object.isBinary && /\.(md|markdown|html)$/.test(e.name))
    .map((e) => ({ path: e.path, name: e.name, text: e.object.text }));
}

export async function readFile(env, path) {
  checkPath(path);
  const { owner, name, branch } = config(env);
  const data = await gh(env, `/repos/${owner}/${name}/contents/${encodeURI(path)}?ref=${encodeURIComponent(branch)}`);
  const bin = atob(data.content.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return { path, text: new TextDecoder().decode(bytes) };
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// One commit for a whole save: new and changed files plus deletions.
// files: [{ path, text } | { path, base64 }], remove: [path]
export async function commit(env, message, files = [], remove = []) {
  files.forEach((f) => checkPath(f.path));
  remove.forEach(checkPath);
  if (!files.length && !remove.length) throw new HttpError(400, 'Nothing to save.');
  const { owner, name, branch } = config(env);
  const repo = `/repos/${owner}/${name}`;

  const blobs = await Promise.all(files.map(async (f) => {
    const blob = await gh(env, `${repo}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: f.base64 != null ? f.base64 : toBase64(f.text), encoding: 'base64' })
    });
    return { path: f.path, mode: '100644', type: 'blob', sha: blob.sha };
  }));

  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(env, `${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    const head = await gh(env, `${repo}/git/commits/${ref.object.sha}`);
    let removals = [];
    if (remove.length) {
      // Deleting a path that does not exist makes GitHub reject the tree, so only remove what is there.
      const tree = await gh(env, `${repo}/git/trees/${head.tree.sha}?recursive=1`);
      const present = new Set(tree.tree.map((t) => t.path));
      removals = remove.filter((p) => present.has(p)).map((p) => ({ path: p, mode: '100644', type: 'blob', sha: null }));
    }
    if (!blobs.length && !removals.length) return { sha: ref.object.sha };
    const tree = await gh(env, `${repo}/git/trees`, {
      method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: [...blobs, ...removals] })
    });
    const next = await gh(env, `${repo}/git/commits`, {
      method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [ref.object.sha] })
    });
    try {
      await gh(env, `${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
        method: 'PATCH', body: JSON.stringify({ sha: next.sha, force: false })
      });
      return { sha: next.sha };
    } catch (err) {
      // Someone else committed in between: rebuild on top of the new head.
      if (err.githubStatus !== 422 && err.githubStatus !== 409) throw err;
    }
  }
  throw new HttpError(409, 'The site changed while saving. Please try again.');
}
