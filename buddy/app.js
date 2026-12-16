'use strict';
// Buddy ideas board: sign in, see everyone's idea branches on one timeline, post ideas with images.

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const LANE_H = 76;
const AXIS_H = 36;
const PAD = 28;

// The login screen lists the four people even before sign-in; colours match the server's seed.
const PEOPLE = [
  { name: 'abdulloh', display: 'Abdulloh', color: '#2f6f5e' },
  { name: 'inomjon', display: 'Inomjon', color: '#c2572e' },
  { name: 'jaloliddin', display: 'Jaloliddin', color: '#3d64b5' },
  { name: 'qilichbek', display: 'Qilichbek', color: '#9a4fb0' },
];

const state = { me: null, users: PEOPLE, ideas: [], files: [], newId: null };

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
    await api('/buddy/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: chosen, password: $('login-password').value }) });
    $('login-password').value = '';
    await start();
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});

$('sign-out').addEventListener('click', async () => {
  await api('/buddy/api/login', { method: 'DELETE' }).catch(() => {});
  state.me = null;
  showLogin();
});

/* ---------------- Board ---------------- */

function lanes() {
  return [{ name: 'main', display: 'Main', color: '#2b2b28' }, ...state.users];
}

function renderLanes() {
  $('lanes').replaceChildren(...lanes().map((l) => el('div', { class: 'lane-label', style: '--c:' + l.color },
    el('span', { class: 'dot' }),
    el('span', {}, l.display, el('small', {}, l.name === 'main' ? 'agreed ideas' : l.name === state.me ? 'your branch' : 'branch')))));
}

function renderGraph() {
  const svg = $('graph');
  const ideas = state.ideas;
  const L = lanes();
  const laneY = (name) => AXIS_H + L.findIndex((l) => l.name === name) * LANE_H + LANE_H / 2;
  const col = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--col-w')) || 132;
  const scroller = $('board-scroll');
  const width = Math.max(scroller.clientWidth, PAD * 2 + Math.max(ideas.length, 1) * col);
  const height = AXIS_H + L.length * LANE_H;
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  const pos = new Map();
  ideas.forEach((idea, i) => pos.set(idea.id, { x: PAD + i * col + col / 2, y: laneY(idea.lane) }));

  const g = [];
  // Lane guides and the day axis.
  L.forEach((l, i) => { if (i > 0) g.push(el('svg:line', { class: 'lane-rule', x1: 0, x2: width, y1: AXIS_H + i * LANE_H, y2: AXIS_H + i * LANE_H })); });
  let lastDay = '';
  ideas.forEach((idea) => {
    const day = fmtDay(idea.created_at);
    if (day === lastDay) return;
    lastDay = day;
    const { x } = pos.get(idea.id);
    g.push(el('svg:text', { class: 'axis-text', x, y: 22, 'text-anchor': 'middle' }, day));
    g.push(el('svg:line', { x1: x, x2: x, y1: 28, y2: height, stroke: '#ecebe4' }));
  });

  // Main: the trunk, end to end.
  g.push(el('svg:line', { x1: 0, x2: width, y1: laneY('main'), y2: laneY('main'), stroke: '#2b2b28', 'stroke-width': 5, 'stroke-linecap': 'round' }));

  // Each person's branch forks off Main just before their first idea and runs to the right edge.
  for (const u of state.users) {
    const own = ideas.filter((i) => i.lane === u.name);
    if (!own.length) continue;
    const x0 = pos.get(own[0].id).x;
    const y = laneY(u.name);
    const fork = x0 - col * 0.55;
    g.push(el('svg:path', { d: `M ${fork} ${laneY('main')} C ${fork + col * 0.3} ${laneY('main')}, ${fork + col * 0.2} ${y}, ${x0} ${y} L ${width} ${y}`, fill: 'none', stroke: u.color, 'stroke-width': 4, 'stroke-linecap': 'round' }));
  }

  // "Builds on" links: a dashed curve from the earlier idea to the later one.
  for (const idea of ideas) {
    if (!idea.parent || !pos.has(idea.parent)) continue;
    const a = pos.get(idea.parent);
    const b = pos.get(idea.id);
    const mx = (a.x + b.x) / 2;
    g.push(el('svg:path', { d: `M ${a.x} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`, fill: 'none', stroke: user(idea.author).color, 'stroke-width': 2, 'stroke-dasharray': '5 5', opacity: 0.8 }));
  }

  // Nodes.
  for (const idea of ideas) {
    const { x, y } = pos.get(idea.id);
    const c = user(idea.author).color;
    const onMain = idea.lane === 'main';
    const node = el('svg:g', {
      class: 'node' + (idea.id === state.newId ? ' is-new' : ''), tabindex: 0, role: 'button', style: '--c:' + c,
      'aria-label': idea.title + ' by ' + user(idea.author).display + ', ' + fmtDay(idea.created_at),
      onclick: () => openDetail(idea.id),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(idea.id); } },
    },
    el('svg:circle', { class: 'halo', cx: x, cy: y, r: 22 }),
    el('svg:circle', { class: 'core', cx: x, cy: y, r: onMain ? 11 : 9, fill: onMain ? '#fff' : c, stroke: c, 'stroke-width': onMain ? 5 : 3 }),
    idea.images.length ? el('svg:text', { x: x + 13, y: y - 9, 'font-size': 11 }, '🖼') : null,
    el('svg:text', { x, y: y + 24, 'text-anchor': 'middle' }, clip(idea.title, Math.max(10, Math.floor(col / 7.6)))),
    el('svg:text', { class: 'node-when', x, y: y + 36, 'text-anchor': 'middle' }, user(idea.author).display));
    node.append(el('svg:title', {}, idea.title));
    g.push(node);
  }
  svg.replaceChildren(...g);
  $('empty').hidden = ideas.length > 0;
}

function renderFeed() {
  const items = [...state.ideas].reverse();
  $('feed').replaceChildren(...items.map((idea) => {
    const u = user(idea.author);
    return el('li', {}, el('button', { type: 'button', class: 'feed__item', style: '--c:' + u.color, onclick: () => openDetail(idea.id) },
      el('p', { class: 'meta' }, el('span', { class: 'tag' }, el('span', { class: 'dot' }), u.display), el('span', {}, fmtFull(idea.created_at)),
        idea.lane === 'main' ? el('span', { class: 'pill pill--main' }, 'Main') : null,
        idea.images.length ? el('span', { class: 'pill' }, idea.images.length + (idea.images.length === 1 ? ' image' : ' images')) : null),
      el('span', { class: 'feed__title' }, idea.title),
      idea.body ? el('span', { class: 'feed__text' }, idea.body) : null));
  }));
}

function render() {
  renderLanes();
  renderGraph();
  renderFeed();
}

async function load({ scrollEnd = false } = {}) {
  const { ideas } = await api('/buddy/api/ideas');
  state.ideas = ideas;
  render();
  if (scrollEnd) $('board-scroll').scrollLeft = $('board-scroll').scrollWidth;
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
    el('img', { src: '/buddy/api/img/' + key, alt: 'Image ' + (i + 1) + ' for ' + idea.title, loading: 'lazy' }))));
  $('detail-delete').hidden = idea.author !== state.me;
  if (!$('detail').open) $('detail').showModal();
}

function openImage(key) {
  $('viewer-img').src = '/buddy/api/img/' + key;
  $('viewer').showModal();
}

$('detail-branch').addEventListener('click', () => { $('detail').close(); openCompose(current.id); });
$('detail-delete').addEventListener('click', async () => {
  if (!current || !confirm('Delete "' + current.title + '"? This cannot be undone.')) return;
  await api('/buddy/api/ideas/' + current.id, { method: 'DELETE' });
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
    ...[...state.ideas].reverse().map((i) => el('option', { value: i.id }, clip(i.title, 48) + ' · ' + user(i.author).display)));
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
    const idea = await api('/buddy/api/ideas', { method: 'POST', body: data });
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
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderGraph, 150); });

/* ---------------- Start ---------------- */

async function start() {
  try {
    const { me, users } = await api('/buddy/api/me');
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
