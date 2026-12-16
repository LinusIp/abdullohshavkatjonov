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

// Only this person starts new branches off Main; the server enforces it too.
const BRANCH_OWNER = 'abdulloh';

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

const pad2 = (n) => String(n).padStart(2, '0');
const STATUS = {
  draft: { label: 'Draft', icon: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5' },
  pending: { label: 'Pending', icon: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  review: { label: 'Review', icon: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z' },
  merged: { label: 'Merged', icon: 'M5 12.5l4.5 4.5L19 7.5' },
};
const icon = (d, cls = 'ico') => el('svg:svg', { class: cls, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, el('svg:path', { d }));
const statusPill = (status) => el('span', { class: 'status status--' + status }, icon(STATUS[status].icon), STATUS[status].label);
const MERGE_ICON = 'M7 4v16M7 8c0 5 10 3 10 9M17 4v3';
const BULB_ICON = 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z';

function renderLegend() {
  const chip = (key, label, color) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(state.filter === key), style: color ? '--c:' + color : undefined,
    onclick: () => { state.filter = state.filter === key ? null : key; render(); },
  }, color ? el('span', { class: 'dot' }) : null, label);
  $('legend').replaceChildren(chip(null, 'Everyone'), ...state.users.map((u) => chip(u.name, u.display, u.color)), chip('merged', 'Merged only', '#16a34a'));
  $('avatars').replaceChildren(...state.users.map((u) => el('span', { class: 'avatar', style: '--c:' + u.color, title: u.display }, u.display[0])));
}

const TOPIC_COLORS = ['#7c5cff', '#16a34a', '#2563eb', '#d97706', '#db2777', '#0891b2'];
const TRASH_ICON = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6';
const trashButton = (idea) => canDelete(idea)
  ? el('button', { type: 'button', class: 'card__menu card__trash', 'aria-label': 'Delete ' + idea.title, title: 'Delete', onclick: () => deleteIdea(idea) }, icon(TRASH_ICON))
  : null;
const BRANCH_ICON = 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9';
/** Mirrors the server: your own ideas; Abdulloh can delete any idea and any big branch. */
const canDelete = (idea) => state.me === BRANCH_OWNER || (idea.kind !== 'topic' && idea.author === state.me);
const topics = () => state.ideas.filter((i) => i.kind === 'topic');
const ideasIn = (topicId) => state.ideas.filter((i) => i.kind === 'idea' && (topicId === 'main' ? !i.branch : i.branch === topicId));
const topicColor = (topicId) => TOPIC_COLORS[Math.max(0, topics().findIndex((t) => t.id === topicId)) % TOPIC_COLORS.length];

function ideaCard(idea, n, numberOf) {
  const u = user(idea.author);
  const merged = idea.status === 'merged';
  const by = ['By ' + u.display, fmtDay(idea.created_at)];
  if (idea.parent && numberOf.has(idea.parent)) by.push('builds on ' + pad2(numberOf.get(idea.parent)));
  const thumbs = idea.images.slice(0, 3).map((key) => el('img', { src: '/api/img/' + key, alt: '', loading: 'lazy' }));
  if (idea.images.length > 3) thumbs.push(el('span', { class: 'thumbs__more' }, '+' + (idea.images.length - 3)));
  return el('li', { class: 'leaf' + (merged ? ' is-merged' : '') + (idea.id === state.newId ? ' is-new' : ''), style: '--c:' + u.color },
    el('span', { class: 'leaf__conn', 'aria-hidden': 'true' },
      el('svg:svg', { viewBox: '0 0 34 30' }, el('svg:path', { d: 'M0 0 Q0 15 15 15 L34 15' })),
      merged ? el('span', { class: 'leaf__node' }, icon(MERGE_ICON)) : el('span', { class: 'leaf__end' })),
    el('article', { class: 'card' },
      el('span', { class: 'card__icon', 'aria-hidden': 'true' }, icon(BULB_ICON), el('span', { class: 'card__num' }, pad2(n))),
      el('div', { class: 'card__body' },
        el('div', { class: 'card__top' },
          el('h4', { class: 'card__title' }, el('button', { type: 'button', class: 'card__open', onclick: () => openDetail(idea.id) }, idea.title)),
          statusPill(idea.status)),
        el('p', { class: 'card__by' }, by.join(' • ')),
        el('div', { class: 'card__foot' },
          thumbs.length ? el('div', { class: 'thumbs' }, thumbs) : el('span', { class: 'card__line' }, (idea.body || '').split('\n')[0]),
          el('div', { class: 'card__actions' }, trashButton(idea),
            el('button', { type: 'button', class: 'card__menu', 'aria-label': 'More for ' + idea.title, onclick: () => openDetail(idea.id) }, '⋮'))))));
}

function renderTree() {
  const allIdeas = state.ideas.filter((i) => i.kind === 'idea');
  const numberOf = new Map(allIdeas.map((idea, i) => [idea.id, i + 1]));
  const keep = (idea) => !state.filter || (state.filter === 'merged' ? idea.status === 'merged' : idea.author === state.filter);
  const top = state.ideas.filter((x) => x.kind === 'topic' || (x.kind === 'idea' && !x.branch && keep(x)));
  const rows = top.map((topic, i) => {
    if (topic.kind === 'idea') {
      // An idea straight on Main hangs off the trunk on its own.
      return el('li', { class: 'twig twig--' + (i % 2 ? 'left' : 'right') + ' twig--solo', style: '--t:#94a3b8' },
        el('div', { class: 'slot' },
          el('span', { class: 'conn', 'aria-hidden': 'true' }, el('svg:svg', { class: 'conn__line', viewBox: '0 0 56 40' }, el('svg:path', { d: 'M0 0 Q0 20 20 20 L56 20' }))),
          el('ol', { class: 'leaves leaves--solo' }, ideaCard(topic, numberOf.get(topic.id), numberOf))));
    }
    const color = topicColor(topic.id);
    const inside = ideasIn(topic.id);
    const shown = inside.filter(keep);
    const merged = inside.filter((x) => x.status === 'merged').length;
    return el('li', { class: 'twig twig--' + (i % 2 ? 'left' : 'right') + (topic.id === state.newId ? ' is-new' : ''), style: '--t:' + color },
      el('div', { class: 'slot' },
        el('span', { class: 'conn', 'aria-hidden': 'true' }, el('svg:svg', { class: 'conn__line', viewBox: '0 0 56 40' }, el('svg:path', { d: 'M0 0 Q0 20 20 20 L56 20' })), el('span', { class: 'conn__end' })),
        el('div', { class: 'topic' },
          el('article', { class: 'tcard' },
            el('span', { class: 'tcard__icon', 'aria-hidden': 'true' }, icon(BRANCH_ICON)),
            el('div', { class: 'tcard__body' },
              el('h3', { class: 'tcard__title' }, el('button', { type: 'button', class: 'card__open', onclick: () => openDetail(topic.id) }, topic.title)),
              el('p', { class: 'card__by' }, inside.length + (inside.length === 1 ? ' idea' : ' ideas') + (merged ? ' • ' + merged + ' merged' : '') + ' • ' + fmtDay(topic.created_at)),
              topic.body ? el('p', { class: 'tcard__line' }, topic.body.split('\n')[0]) : null),
            el('div', { class: 'tcard__actions' }, el('button', { type: 'button', class: 'tcard__add', onclick: () => openCompose({ branch: topic.id }) }, '+ Add idea'), trashButton(topic))),
          shown.length ? el('ol', { class: 'leaves' }, shown.map((idea) => ideaCard(idea, numberOf.get(idea.id), numberOf))) : null)));
  });
  $('tree').replaceChildren(...rows);
  const owner = state.me === BRANCH_OWNER;
  const hint = $('member-hint');
  hint.hidden = state.ideas.length > 0;
  hint.textContent = owner
    ? 'Post an idea straight on Main with + New idea, or group ideas under a big branch with + Add Big Branch.'
    : 'Post an idea with + New idea, straight on Main or inside a big branch. Abdulloh merges ideas.';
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
    el('span', {}, fmtFull(idea.created_at)));
  const isTopic = idea.kind === 'topic';
  $('detail-status').hidden = isTopic;
  $('detail-branch').textContent = isTopic ? 'Add an idea here' : 'Build on this idea';
  // Only Abdulloh merges or un-merges; the server checks it too.
  const locked = state.me !== BRANCH_OWNER && idea.status === 'merged';
  $('detail-status').replaceChildren(...Object.keys(STATUS).map((key) => el('button', {
    type: 'button', role: 'radio', class: 'statusbar__opt status--' + key, 'aria-checked': String(idea.status === key),
    disabled: (locked || (key === 'merged' && state.me !== BRANCH_OWNER)) && idea.status !== key,
    title: key === 'merged' && state.me !== BRANCH_OWNER ? 'Only Abdulloh merges ideas' : undefined,
    onclick: async () => {
      if (idea.status === key) return;
      await api('/api/ideas/' + idea.id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: key }) });
      await load();
      openDetail(idea.id);
    },
  }, icon(STATUS[key].icon), STATUS[key].label)));
  $('detail-title').textContent = idea.title;
  $('detail-body').textContent = idea.body || '';
  $('detail-body').hidden = !idea.body;
  const parent = idea.parent && state.ideas.find((i) => i.id === idea.parent);
  $('detail-parent').hidden = !parent;
  if (parent) $('detail-parent').replaceChildren('Builds on ', el('button', { type: 'button', onclick: () => openDetail(parent.id) }, parent.title), ' by ' + user(parent.author).display);
  $('detail-images').replaceChildren(...idea.images.map((key, i) => el('button', { type: 'button', 'aria-label': 'Open image ' + (i + 1), onclick: () => openImage(key) },
    el('img', { src: '/api/img/' + key, alt: 'Image ' + (i + 1) + ' for ' + idea.title, loading: 'lazy' }))));
  $('detail-delete').hidden = !canDelete(idea);
  if (!$('detail').open) $('detail').showModal();
}

function openImage(key) {
  $('viewer-img').src = '/api/img/' + key;
  $('viewer').showModal();
}

$('detail-branch').addEventListener('click', () => {
  $('detail').close();
  openCompose(current.kind === 'topic' ? { branch: current.id } : { branch: current.branch || 'main', parent: current.id });
});
async function deleteIdea(idea) {
  const inside = idea.kind === 'topic' ? ideasIn(idea.id).length : 0;
  const what = idea.kind === 'topic'
    ? 'Delete the big branch "' + idea.title + '"' + (inside ? ' and the ' + inside + (inside === 1 ? ' idea' : ' ideas') + ' inside it' : '') + '?'
    : 'Delete "' + idea.title + '"' + (idea.author !== state.me ? ' by ' + user(idea.author).display : '') + '?';
  if (!confirm(what + ' This cannot be undone.')) return;
  try { await api('/api/ideas/' + idea.id, { method: 'DELETE' }); } catch (ex) { alert(ex.message); return; }
  if ($('detail').open) $('detail').close();
  await load();
}
$('detail-delete').addEventListener('click', () => current && deleteIdea(current));

/* ---------------- Compose ---------------- */

function fillParents(branch, parent = '') {
  const numberOf = new Map(state.ideas.filter((i) => i.kind === 'idea').map((idea, i) => [idea.id, i + 1]));
  $('compose-parent').replaceChildren(el('option', { value: '' }, 'Nothing'),
    ...ideasIn(branch).map((i) => el('option', { value: i.id }, pad2(numberOf.get(i.id)) + ' · ' + clip(i.title, 44) + ' · ' + user(i.author).display)).reverse());
  $('compose-parent').value = parent;
}

/** kind 'topic' (Abdulloh only) or an idea inside `branch`, optionally building on `parent`. */
function openCompose({ kind = 'idea', branch = '', parent = '' } = {}) {
  const form = $('compose-form');
  form.reset();
  state.files = [];
  renderPreviews();
  $('compose-error').hidden = true;
  const isTopic = kind === 'topic';
  $('compose-kind').value = kind;
  $('branch-field').hidden = isTopic;
  $('idea-fields').hidden = isTopic;
  $('compose-branch').required = !isTopic;
  $('title-label').textContent = isTopic ? 'Branch name (for example Business)' : 'Idea title';
  $('compose-title').textContent = isTopic ? 'New big branch' : parent ? 'Build on an idea' : 'New idea';
  $('compose-submit').textContent = isTopic ? 'Create branch' : 'Post idea';
  if (!isTopic) {
    $('compose-branch').replaceChildren(el('option', { value: 'main' }, 'Main (straight on the main line)'), ...topics().map((t) => el('option', { value: t.id }, t.title)));
    $('compose-branch').value = branch || 'main';
    $('compose-status').querySelector('option[value="merged"]').hidden = state.me !== BRANCH_OWNER;
    fillParents($('compose-branch').value, parent);
    $('compose-status').value = 'draft';
  }
  $('compose').showModal();
  form.elements.title.focus();
}
$('compose-branch').addEventListener('change', (e) => fillParents(e.target.value));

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
  data.set('kind', form.elements.kind.value);
  if (form.elements.kind.value === 'idea') {
    data.set('branch', form.elements.branch.value);
    data.set('status', form.elements.status.value);
    data.set('parent', form.elements.parent.value);
  }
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
$('add-branch').addEventListener('click', () => openCompose({ kind: 'topic' }));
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
  const owner = state.me === BRANCH_OWNER;
  $('add-branch').parentElement.hidden = !owner;
  $('me').replaceChildren(el('span', { class: 'dot', style: '--c:' + u.color }), u.display);
  await load({ scrollEnd: true });
}

start();
