'use strict';
// Buddy ideas board: sign in, see everyone's idea branches on one timeline, post ideas with images.

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

// The login screen lists the four people even before sign-in; colours match the server's seed.
const PEOPLE = [
  { name: 'abdulloh', display: 'Abdulloh', color: '#2f6f5e' },
  { name: 'inomjon', display: 'Inomjon', color: '#c2572e' },
  { name: 'jaloliddin', display: 'Jaloliddin', color: '#3d64b5' },
  { name: 'qilichbek', display: 'Qilichbek', color: '#9a4fb0' },
];

const state = { me: null, users: PEOPLE, ideas: [], files: [], newId: null, filter: null };

function el(tag, attrs = {}, ...children) {
  const node = tag.startsWith('svg:') ? document.createElementNS(SVG, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.setAttribute('class', v);
    // The page's CSP forbids inline style attributes, so set properties through CSSOM instead.
    else if (k === 'style') for (const decl of String(v).split(';')) { const i = decl.indexOf(':'); if (i > 0) node.style.setProperty(decl.slice(0, i).trim(), decl.slice(i + 1).trim()); }
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c.nodeType ? c : document.createTextNode(String(c)));
  return node;
}

async function api(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  return data;
}

const user = (name) => state.users.find((u) => u.name === name) || { name, display: name, color: '#888' };
const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtFull = (ms) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/* ---------------- Sign in ---------------- */

let chosen = null;
function showLogin() {
  $('app').hidden = true;
  $('login').hidden = false;
  const box = $('login-people');
  box.replaceChildren(...PEOPLE.map((p) => el('button', {
    type: 'button', class: 'person', role: 'radio', 'aria-checked': String(chosen === p.name), style: '--c:' + p.color,
    onclick: () => { chosen = p.name; showLogin(); $('login-password').focus(); },
  }, el('span', { class: 'dot' }), p.display)));
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('login-error');
  err.hidden = true;
  if (!chosen) { err.textContent = 'Pick your name first.'; err.hidden = false; return; }
  try {
    await api('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: chosen, password: $('login-password').value }) });
    $('login-password').value = '';
    await start();
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});

$('sign-out').addEventListener('click', async () => {
  await api('/api/login', { method: 'DELETE' }).catch(() => {});
  state.me = null;
  showLogin();
});

/* ---------------- Tree ---------------- */

const MAIN_COLOR = '#3f3f3a';
const pad2 = (n) => String(n).padStart(2, '0');
const firstLine = (text) => (text || '').split('\n').find((l) => l.trim()) || '';

function renderLegend() {
  const chip = (name, label, color) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(state.filter === name), style: color ? '--c:' + color : undefined,
    onclick: () => { state.filter = state.filter === name ? null : name; render(); },
  }, color ? el('span', { class: 'dot' }) : null, label);
  $('legend').replaceChildren(chip(null, 'Everyone'), ...state.users.map((u) => chip(u.name, u.display, u.color)), chip('main', 'Main only', MAIN_COLOR));
}

function renderTree() {
  const numbered = state.ideas.map((idea, i) => ({ idea, n: i + 1 }));
  const numberOf = new Map(numbered.map(({ idea, n }) => [idea.id, n]));
  const shown = numbered.filter(({ idea }) => !state.filter || (state.filter === 'main' ? idea.lane === 'main' : idea.author === state.filter));
  const rows = shown.map(({ idea, n }, i) => {
    const u = user(idea.author);
    const onMain = idea.lane === 'main';
    const color = onMain ? MAIN_COLOR : u.color;
    const icon = idea.images.length
      ? el('img', { src: '/api/img/' + idea.images[0], alt: '', loading: 'lazy' })
      : el('span', { class: 'card__initial', 'aria-hidden': 'true' }, u.display[0]);
    const meta = [u.display, fmtDay(idea.created_at)];
    if (idea.parent && numberOf.has(idea.parent)) meta.push('builds on ' + pad2(numberOf.get(idea.parent)));
    if (idea.images.length > 1) meta.push(idea.images.length + ' images');
    return el('li', { class: 'twig twig--' + (i % 2 ? 'left' : 'right') + (idea.id === state.newId ? ' is-new' : ''), style: '--c:' + color },
      el('div', { class: 'slot' },
        el('svg:svg', { class: 'branch', viewBox: '0 0 64 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
          el('svg:path', { d: 'M0 0 C0 38, 22 50, 64 50', 'vector-effect': 'non-scaling-stroke' })),
        el('button', { type: 'button', class: 'card', onclick: () => openDetail(idea.id), 'aria-label': pad2(n) + ': ' + idea.title + ', by ' + u.display },
          el('span', { class: 'card__icon' }, icon, el('span', { class: 'card__num' }, pad2(n))),
          el('span', { class: 'card__text' },
            el('span', { class: 'card__title' }, onMain ? el('span', { class: 'pill pill--main' }, 'Main') : null, idea.title),
            firstLine(idea.body) ? el('span', { class: 'card__line' }, firstLine(idea.body)) : null,
            el('span', { class: 'card__meta' }, meta.join(' · '))))));
  });
  $('tree').replaceChildren(el('li', { class: 'tree__start', 'aria-hidden': 'true' }, el('span', {}, 'Main')), ...rows);
  $('empty').hidden = state.ideas.length > 0;
  $('tree').hidden = state.ideas.length === 0;
}

function render() {
  renderLegend();
  renderTree();
}

async function load({ scrollEnd = false } = {}) {
  const { ideas } = await api('/api/ideas');
  state.ideas = ideas;
  render();
  if (scrollEnd && state.newId) document.querySelector('.twig.is-new')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ---------------- Detail ---------------- */

let current = null;
function openDetail(id) {
  const idea = state.ideas.find((i) => i.id === id);
  if (!idea) return;
  current = idea;
  const u = user(idea.author);
  $('detail-meta').replaceChildren(el('span', { class: 'tag', style: '--c:' + u.color }, el('span', { class: 'dot' }), u.display),
    el('span', {}, fmtFull(idea.created_at)), el('span', { class: 'pill' + (idea.lane === 'main' ? ' pill--main' : '') }, idea.lane === 'main' ? 'Main' : u.display + "'s branch"));
  $('detail-title').textContent = idea.title;
  $('detail-body').textContent = idea.body || '';
  $('detail-body').hidden = !idea.body;
  const parent = idea.parent && state.ideas.find((i) => i.id === idea.parent);
  $('detail-parent').hidden = !parent;
  if (parent) $('detail-parent').replaceChildren('Builds on ', el('button', { type: 'button', onclick: () => openDetail(parent.id) }, parent.title), ' by ' + user(parent.author).display);
  $('detail-images').replaceChildren(...idea.images.map((key, i) => el('button', { type: 'button', 'aria-label': 'Open image ' + (i + 1), onclick: () => openImage(key) },
    el('img', { src: '/api/img/' + key, alt: 'Image ' + (i + 1) + ' for ' + idea.title, loading: 'lazy' }))));
  $('detail-delete').hidden = idea.author !== state.me;
  if (!$('detail').open) $('detail').showModal();
}

function openImage(key) {
  $('viewer-img').src = '/api/img/' + key;
  $('viewer').showModal();
}

$('detail-branch').addEventListener('click', () => { $('detail').close(); openCompose(current.id); });
$('detail-delete').addEventListener('click', async () => {
  if (!current || !confirm('Delete "' + current.title + '"? This cannot be undone.')) return;
  await api('/api/ideas/' + current.id, { method: 'DELETE' });
  $('detail').close();
  await load();
});

/* ---------------- Compose ---------------- */

function openCompose(parentId = '') {
  const form = $('compose-form');
  form.reset();
  state.files = [];
  renderPreviews();
  $('compose-error').hidden = true;
  const me = user(state.me);
  $('compose-lane').replaceChildren(el('option', { value: state.me }, 'My branch (' + me.display + ')'), el('option', { value: 'main' }, 'Main (agreed by the team)'));
  $('compose-parent').replaceChildren(el('option', { value: '' }, 'Nothing, a new idea'),
    ...state.ideas.map((i, n) => el('option', { value: i.id }, pad2(n + 1) + ' · ' + clip(i.title, 44) + ' · ' + user(i.author).display)).reverse());
  $('compose-parent').value = parentId;
  $('compose-title').textContent = parentId ? 'Build on an idea' : 'New idea';
  $('compose').showModal();
  form.elements.title.focus();
}

function addFiles(list) {
  const ok = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  for (const f of list) {
    if (!ok.includes(f.type)) continue;
    if (state.files.length >= 6) break;
    state.files.push(f);
  }
  renderPreviews();
}

function renderPreviews() {
  for (const img of $('previews').querySelectorAll('img')) URL.revokeObjectURL(img.src);
  $('previews').replaceChildren(...state.files.map((f, i) => el('div', { class: 'preview' },
    el('img', { src: URL.createObjectURL(f), alt: f.name || 'Pasted image' }),
    el('button', { type: 'button', 'aria-label': 'Remove image', onclick: () => { state.files.splice(i, 1); renderPreviews(); } }, '×'))));
}

$('files').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); addFiles(e.dataTransfer.files); });
$('compose').addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});

$('compose-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = new FormData();
  data.set('title', form.elements.title.value);
  data.set('body', form.elements.body.value);
  data.set('lane', form.elements.lane.value);
  data.set('parent', form.elements.parent.value);
  for (const f of state.files) data.append('images', f, f.name || 'screenshot.png');
  const btn = $('compose-submit');
  btn.disabled = true;
  btn.textContent = 'Posting…';
  try {
    const idea = await api('/api/ideas', { method: 'POST', body: data });
    state.newId = idea.id;
    $('compose').close();
    await load({ scrollEnd: true });
  } catch (ex) {
    $('compose-error').textContent = ex.message;
    $('compose-error').hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Post idea';
  }
});

$('new-idea').addEventListener('click', () => openCompose());
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
}

/* ---------------- Start ---------------- */

async function start() {
  try {
    const { me, users } = await api('/api/me');
    state.me = me;
    state.users = users;
  } catch {
    showLogin();
    return;
  }
  $('login').hidden = true;
  $('app').hidden = false;
  const u = user(state.me);
  $('me').replaceChildren(el('span', { class: 'dot', style: '--c:' + u.color }), u.display);
  await load({ scrollEnd: true });
}

start();
