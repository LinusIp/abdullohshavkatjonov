// Site admin: posts, photos & videos, projects, bio, settings, videos and comments.
// Content is saved as commits to the GitHub repository (Cloudflare then rebuilds
// the site); videos go to Cloudflare Stream; likes and comments live in D1.
import yaml from './vendor/js-yaml.mjs';
import { marked } from './vendor/marked.esm.js';

/* ---------------------------------------------------------------- helpers */

const app = document.getElementById('app');
let status = null;                 // what is connected, from /api/admin/status
const cache = {};                  // dir -> parsed entries
const pending = new Map();         // repo path -> { base64, url } images not yet committed

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function toast(message, isError) {
  const el = h('div', { class: 'toast' + (isError ? ' toast--error' : ''), role: isError ? 'alert' : 'status' }, message);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), isError ? 9000 : 5000);
}

class ApiError extends Error {}

async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'x-admin': '1', ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}) },
    body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (res.status === 401 && !path.endsWith('/login')) { showLogin(); throw new ApiError('Please sign in again.'); }
  if (!res.ok) throw new ApiError((data && data.error) || `Request failed (${res.status}).`);
  return data;
}

function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Working…'; btn.disabled = true; }
  else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
}

function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'untitled';
}
const pad = (n) => String(n).padStart(2, '0');
function today() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function timeStamp() { const d = new Date(); return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; }
function dateOf(v) {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v));
  return m ? m[1] : '';
}
function fmtDate(v) {
  const d = dateOf(v);
  if (!d) return '';
  return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtSize(n) {
  if (n > 1e9) return (n / 1e9).toFixed(2) + ' GB';
  if (n > 1e6) return (n / 1e6).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1e3)) + ' KB';
}
// Stream videos are stored as their player link: https://customer-x.cloudflarestream.com/<uid>/iframe
const isStream = (url) => /\/iframe(\?|$)/.test(url || '');
const streamThumb = (url, height = 360) => url.replace(/\/iframe.*$/, `/thumbnails/thumbnail.jpg?time=1s&height=${height}`);
const STREAM_ALLOW = 'accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen';
function player(url) {
  return isStream(url)
    ? h('iframe', { src: url, allow: STREAM_ALLOW, allowfullscreen: true, loading: 'lazy', title: 'Video', class: 'player' })
    : h('video', { src: url, controls: true, preload: 'metadata', playsInline: true });
}
function videoThumb(url) {
  return isStream(url) ? h('img', { src: streamThumb(url), alt: '', loading: 'lazy' }) : h('video', { src: url + '#t=0.1', muted: true, preload: 'metadata' });
}
function fmtDuration(sec) {
  if (!sec) return '';
  const s = Math.round(sec);
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (hh ? hh + ':' + pad(mm) : mm) + ':' + pad(ss);
}
function stars(n) { return n ? '★'.repeat(n) + '☆'.repeat(5 - n) : ''; }

// Where an image path from the repo can be seen right now: a fresh upload,
// the built site, or (before the next build finishes) GitHub itself.
function mediaUrl(path) {
  if (!path) return '';
  if (/^(https?:)?\/\//.test(path)) return path;
  const clean = path.replace(/^\//, '');
  if (pending.has(clean)) return pending.get(clean).url;
  return '/' + clean;
}
function rawUrl(path) {
  if (!status || !status.repo) return '';
  return `https://raw.githubusercontent.com/${status.repo}/${status.branch}/${path.replace(/^\//, '')}`;
}
function img(path, attrs = {}) {
  const el = h('img', { src: mediaUrl(path), alt: '', loading: 'lazy', ...attrs });
  el.addEventListener('error', () => {
    const fallback = rawUrl(path);
    if (fallback && el.src !== fallback && !/^(https?:)?\/\//.test(path)) el.src = fallback;
  }, { once: true });
  return el;
}

/* ------------------------------------------------------- front matter */

const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
function parseDoc(text) {
  const m = FM.exec(text);
  if (!m) return { data: {}, body: text };
  let data = {};
  try { data = yaml.load(m[1], { schema: yaml.CORE_SCHEMA }) || {}; } catch (e) { console.warn('Bad front matter', e); }
  return { data, body: m[2] };
}
function clean(value) {
  if (Array.isArray(value)) {
    const list = value.map(clean).filter((v) => v !== undefined);
    return list.length ? list : undefined;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) { const c = clean(v); if (c !== undefined) out[k] = c; }
    return Object.keys(out).length ? out : undefined;
  }
  if (value === '' || value == null || (typeof value === 'number' && Number.isNaN(value))) return undefined;
  return value;
}
function dumpYaml(data) {
  return yaml.dump(clean(data) || {}, { schema: yaml.CORE_SCHEMA, lineWidth: -1, noRefs: true, quotingType: '"' });
}
function buildDoc(data, body) {
  const b = (body || '').replace(/\s+$/, '');
  return `---\n${dumpYaml(data)}---\n${b ? b + '\n' : ''}`;
}

/* -------------------------------------------------------------- uploads */

function fileToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// Phone photos are often 5-10 MB. Big JPEG/WebP/HEIC-decoded images are scaled
// to at most 2400 px on the long side, which keeps pages quick to load.
async function shrinkImage(file) {
  const MAX = 2400;
  if (!/^image\/(jpeg|webp)$/.test(file.type) || file.size < 1.2e6 || !window.createImageBitmap) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 3e6) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept });
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.click();
  });
}

// Stages an image for the next save; returns its repo path.
async function stageImage(file, folder) {
  if (file.size > 25e6) throw new ApiError('Images must be under 25 MB.');
  const small = await shrinkImage(file);
  const ext = (small.name.split('.').pop() || 'jpg').toLowerCase().replace('jpeg', 'jpg');
  if (!/^(png|jpg|gif|webp|avif|svg)$/.test(ext)) throw new ApiError('Use a PNG, JPG, GIF, WebP, AVIF or SVG image.');
  const base = slugify(small.name.replace(/\.\w+$/, '')).slice(0, 40);
  const path = `${folder}/${Date.now().toString(36)}-${base}.${ext}`;
  pending.set(path, { base64: await fileToBase64(small), url: URL.createObjectURL(small) });
  return path;
}
function stagedFor(text) {
  const out = [];
  for (const [path, f] of pending) if (text.includes(path)) out.push({ path, base64: f.base64 });
  return out;
}

// How long a video is, read in the browser before uploading (Stream reserves that
// many minutes while the upload runs). Unknown for formats the browser cannot open.
function videoSeconds(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = (n) => { URL.revokeObjectURL(url); resolve(Number.isFinite(n) && n > 0 ? n : null); };
    v.preload = 'metadata';
    v.onloadedmetadata = () => done(v.duration);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

// Uploads straight from the browser to Cloudflare Stream with the tus protocol:
// 50 MB pieces, each retried, and a dropped connection resumes where it stopped.
async function uploadVideo(file, onProgress) {
  if (!status.videos) throw new ApiError('Cloudflare Stream is not connected yet (STREAM_ACCOUNT_ID and STREAM_API_TOKEN).');
  if (!/^video\//.test(file.type) && !/\.(mp4|m4v|mov|mkv|webm|avi|flv|mpe?g|wmv|3gp|ogv|mxf|ts)$/i.test(file.name)) {
    throw new ApiError('That file does not look like a video.');
  }
  const seconds = await videoSeconds(file);
  const { uploadUrl, uid } = await api('/api/admin/videos', { method: 'POST', body: { name: file.name, size: file.size, seconds } });
  const CHUNK = 50 * 1024 * 1024; // a multiple of 256 KiB, as Stream requires
  const tus = (method, headers, body, onUp) => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, uploadUrl);
    xhr.setRequestHeader('Tus-Resumable', '1.0.0');
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    if (onUp) xhr.upload.onprogress = (e) => onUp(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(xhr) : reject(new ApiError(`Upload failed (${xhr.status}).`)));
    xhr.onerror = () => reject(new ApiError('Network error while uploading.'));
    xhr.send(body);
  });
  let offset = 0;
  let failures = 0;
  while (offset < file.size) {
    const chunk = file.slice(offset, Math.min(file.size, offset + CHUNK));
    try {
      const xhr = await tus('PATCH', { 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' }, chunk,
        (loaded) => onProgress((offset + loaded) / file.size));
      const next = Number(xhr.getResponseHeader('Upload-Offset'));
      offset = Number.isFinite(next) && next > offset ? next : offset + chunk.size;
      failures = 0;
      onProgress(offset / file.size);
    } catch (e) {
      if (++failures > 5) throw new ApiError(`${e.message} Try again; the upload will restart.`);
      await new Promise((r) => setTimeout(r, 2000 * failures));
      // Ask Stream how much it already has, then carry on from there.
      try {
        const head = await tus('HEAD', {});
        const have = Number(head.getResponseHeader('Upload-Offset'));
        if (Number.isFinite(have)) offset = have;
      } catch { /* keep the old offset and retry */ }
    }
  }
  const { video } = await api(`/api/admin/videos?uid=${uid}`);
  if (!video.url) throw new ApiError('Uploaded, but Stream did not return a player link yet. Find it in the Video library in a minute.');
  return video;
}
function safeError(text) { try { return JSON.parse(text).error; } catch { return ''; } }

function progressBar() {
  const bar = h('span');
  const text = h('span', { class: 'progress-text' });
  const el = h('div', { hidden: true }, h('div', { class: 'progress' }, bar), text);
  return {
    el,
    set(fraction, label) { el.hidden = false; bar.style.width = (fraction * 100).toFixed(1) + '%'; text.textContent = label || Math.round(fraction * 100) + '%'; },
    hide() { el.hidden = true; }
  };
}

/* --------------------------------------------------------------- fields */
// Each field returns { el, get(), validate?() }.

function field(label, control, hint, id) {
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    control,
    hint ? h('p', { class: 'hint' }, hint) : null);
}

let uid = 0;
const nextId = () => 'f' + (++uid);

const FIELDS = {
  string(def, value) {
    const id = nextId();
    const input = h('input', { id, type: def.inputType || 'text', value: value ?? '', placeholder: def.placeholder || '', required: def.required });
    return { el: field(def.label, input, def.hint, id), get: () => input.value.trim(), input };
  },
  text(def, value) {
    const id = nextId();
    const input = h('textarea', { id, rows: def.rows || 4 });
    input.value = value ?? '';
    return { el: field(def.label, input, def.hint, id), get: () => input.value.trim() };
  },
  date(def, value) {
    const id = nextId();
    const input = h('input', { id, type: 'date', value: dateOf(value) || (def.required ? today() : ''), required: def.required });
    // Keep an existing value such as "2025-08-09 11:00:30 +0000" (it fixes the post's time) unless the day changes.
    const get = () => (value && input.value === dateOf(value) ? value : input.value);
    return { el: field(def.label, input, def.hint, id), get };
  },
  number(def, value) {
    const id = nextId();
    const input = h('input', { id, type: 'number', value: value ?? '', step: 'any' });
    return { el: field(def.label, input, def.hint, id), get: () => input.value === '' ? undefined : Number(input.value) };
  },
  boolean(def, value) {
    const input = h('input', { type: 'checkbox', checked: Boolean(value) });
    return { el: h('div', { class: 'field' }, h('label', { class: 'check' }, input, def.label), def.hint ? h('p', { class: 'hint' }, def.hint) : null), get: () => input.checked || undefined };
  },
  select(def, value) {
    const id = nextId();
    const sel = h('select', { id }, def.options.map(([v, l]) => h('option', { value: v, selected: String(value ?? def.default) === v }, l)));
    return { el: field(def.label, sel, def.hint, id), get: () => sel.value };
  },
  list(def, value) {
    const rows = h('div', { class: 'rows' });
    const add = (v = '') => {
      const input = h('input', { type: 'text', value: v, class: 'input' });
      const row = h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'btn btn--small btn--danger', 'aria-label': 'Remove', onclick: () => row.remove() }, '✕'));
      rows.append(row);
      return input;
    };
    (Array.isArray(value) ? value : value ? [value] : []).forEach((v) => add(String(v)));
    const el = h('div', { class: 'field' }, h('span', { class: 'label' }, def.label), def.hint ? h('p', { class: 'hint' }, def.hint) : null, rows,
      h('div', {}, h('button', { type: 'button', class: 'btn btn--small', onclick: () => add().focus() }, '+ Add')));
    return { el, get: () => [...rows.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean) };
  },
  objects(def, value) {
    const rows = h('div', { class: 'rows' });
    const add = (obj = {}) => {
      const inputs = def.fields.map((f) => {
        const input = h('input', { type: 'text', class: 'input', value: obj[f.name] ?? '', 'aria-label': f.label });
        return { name: f.name, input, el: h('div', { class: 'field' }, h('span', { class: 'label small' }, f.label), input) };
      });
      const row = h('div', { class: 'row--obj' }, inputs.map((i) => i.el),
        h('button', { type: 'button', class: 'btn btn--small btn--danger', 'aria-label': 'Remove', onclick: () => row.remove() }, '✕'));
      row._inputs = inputs;
      rows.append(row);
    };
    (Array.isArray(value) ? value : []).forEach((o) => add(o || {}));
    const el = h('div', { class: 'field' }, h('span', { class: 'label' }, def.label), def.hint ? h('p', { class: 'hint' }, def.hint) : null, rows,
      h('div', {}, h('button', { type: 'button', class: 'btn btn--small', onclick: () => add() }, '+ Add')));
    return {
      el,
      get: () => [...rows.children].map((row) => Object.fromEntries(row._inputs.map((i) => [i.name, i.input.value.trim()])))
        .filter((o) => Object.values(o).some(Boolean))
    };
  },
  image(def, value) {
    let current = value || '';
    const preview = h('div', { class: 'media__preview' });
    const draw = () => {
      preview.replaceChildren(current ? img(current) : h('div', { class: 'media__empty' }, 'No image'));
      removeBtn.hidden = !current;
    };
    const choose = h('button', { type: 'button', class: 'btn btn--small' }, current ? 'Replace image' : 'Upload image');
    const removeBtn = h('button', { type: 'button', class: 'btn btn--small btn--danger', onclick: () => { current = ''; draw(); } }, 'Remove');
    choose.addEventListener('click', async () => {
      const file = await pickFile('image/*');
      if (!file) return;
      busy(choose, true, 'Preparing…');
      try { current = await stageImage(file, def.folder || 'assets'); draw(); }
      catch (e) { toast(e.message, true); }
      finally { busy(choose, false); choose.textContent = 'Replace image'; }
    });
    draw();
    const el = h('div', { class: 'field' }, h('span', { class: 'label' }, def.label), def.hint ? h('p', { class: 'hint' }, def.hint) : null,
      h('div', { class: 'media' }, preview, h('div', { class: 'media__actions' }, choose, removeBtn)));
    return { el, get: () => current };
  },
  video(def, value) {
    let current = value || '';
    const preview = h('div', { class: 'media__preview' });
    const bar = progressBar();
    const choose = h('button', { type: 'button', class: 'btn btn--small' }, 'Upload video');
    const pickLib = h('button', { type: 'button', class: 'btn btn--small' }, 'Choose from library');
    const urlBtn = h('button', { type: 'button', class: 'btn btn--small' }, 'Paste a link');
    const removeBtn = h('button', { type: 'button', class: 'btn btn--small btn--danger', onclick: () => { current = ''; draw(); } }, 'Remove');
    const draw = () => {
      preview.replaceChildren(current ? player(current)
        : h('div', { class: 'media__empty' }, 'No video. Up to 6 hours long; it is stored and streamed by Cloudflare Stream.'));
      removeBtn.hidden = !current;
    };
    choose.addEventListener('click', async () => {
      const file = await pickFile('video/*');
      if (!file) return;
      choose.disabled = true;
      try {
        const done = await uploadVideo(file, (f) => bar.set(f, `Uploading ${fmtSize(file.size * f)} of ${fmtSize(file.size)}…`));
        current = done.url; draw(); bar.set(1, 'Uploaded. Stream needs a few minutes to prepare it; you can save now.');
      } catch (e) { toast(e.message, true); bar.hide(); }
      finally { choose.disabled = false; }
    });
    pickLib.addEventListener('click', async () => {
      const chosen = await chooseVideo();
      if (chosen) { current = chosen; draw(); }
    });
    urlBtn.addEventListener('click', () => {
      const v = prompt('Video link (a Cloudflare Stream player link ending in /iframe, or an MP4/WebM file URL):', current);
      if (v != null) { current = v.trim(); draw(); }
    });
    draw();
    const el = h('div', { class: 'field' }, h('span', { class: 'label' }, def.label), def.hint ? h('p', { class: 'hint' }, def.hint) : null,
      h('div', { class: 'media' }, preview, bar.el, h('div', { class: 'media__actions' }, choose, pickLib, urlBtn, removeBtn)));
    return { el, get: () => current };
  },
  markdown(def, value) {
    const ta = h('textarea', { spellcheck: true, 'aria-label': def.label });
    ta.value = value || '';
    const preview = h('div', { class: 'md__preview prose', hidden: true });
    const bar = progressBar();
    const wrap = (before, after = before, placeholder = 'text') => {
      const { selectionStart: s, selectionEnd: e, value: v } = ta;
      const sel = v.slice(s, e) || placeholder;
      ta.setRangeText(before + sel + after, s, e, 'end');
      ta.selectionStart = s + before.length; ta.selectionEnd = s + before.length + sel.length;
      ta.focus();
    };
    const linePrefix = (prefix) => {
      const s = ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
      ta.setRangeText(prefix, s, s, 'end'); ta.focus();
    };
    const insert = (text) => {
      const s = ta.selectionStart;
      const before = ta.value.slice(0, s);
      const lead = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
      ta.setRangeText(lead + text + '\n\n', s, ta.selectionEnd, 'end'); ta.focus();
    };
    const togglePreview = (btn) => {
      const on = preview.hidden;
      if (on) {
        // Show staged uploads and repo-relative images in the preview.
        const html = marked.parse(ta.value, { gfm: true, breaks: false });
        preview.innerHTML = html;
        preview.querySelectorAll('img, video').forEach((m) => {
          const src = m.getAttribute('src') || '';
          if (!/^(https?:)?\/\//.test(src)) m.src = mediaUrl(src);
        });
      }
      preview.hidden = !on; ta.hidden = on;
      btn.setAttribute('aria-pressed', String(on));
    };
    const tool = (label, title, fn) => h('button', { type: 'button', title, 'aria-label': title, onclick: (e) => fn(e.currentTarget) }, label);
    const toolbar = h('div', { class: 'md__bar', role: 'toolbar', 'aria-label': 'Formatting' },
      tool('B', 'Bold', () => wrap('**')),
      tool('I', 'Italic', () => wrap('*')),
      tool('H2', 'Heading', () => linePrefix('## ')),
      tool('H3', 'Small heading', () => linePrefix('### ')),
      tool('• List', 'Bulleted list', () => linePrefix('- ')),
      tool('“ Quote', 'Quote', () => linePrefix('> ')),
      tool('</>', 'Code block', () => wrap('\n```\n', '\n```\n', 'code')),
      tool('Link', 'Link', () => { const url = prompt('Link address:'); if (url) wrap('[', `](${url})`, 'link text'); }),
      h('span', { class: 'sep' }),
      tool('🖼 Image', 'Insert image', async (btn) => {
        const file = await pickFile('image/*');
        if (!file) return;
        busy(btn, true, 'Preparing…');
        try { const path = await stageImage(file, 'assets'); insert(`![${file.name.replace(/\.\w+$/, '')}](${path})`); }
        catch (e) { toast(e.message, true); }
        finally { busy(btn, false); }
      }),
      tool('🎬 Video', 'Insert video', async (btn) => {
        const choice = await chooseVideo(true);
        if (!choice) return;
        let url = choice;
        if (choice instanceof File) {
          btn.disabled = true;
          try { url = (await uploadVideo(choice, (f) => bar.set(f, `Uploading video… ${Math.round(f * 100)}%`))).url; bar.set(1, 'Uploaded. Stream prepares it in a few minutes.'); }
          catch (e) { toast(e.message, true); bar.hide(); return; }
          finally { btn.disabled = false; }
        }
        insert(isStream(url)
          ? `<iframe class="video-embed" src="${url}" title="Video" allow="${STREAM_ALLOW}" allowfullscreen loading="lazy"></iframe>`
          : `<video controls preload="metadata" playsinline src="${url}"></video>`);
      }),
      tool('▶ YouTube', 'Insert YouTube video', () => {
        const link = prompt('YouTube link:');
        const id = link && (/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/.exec(link) || [])[1];
        if (id) insert(`<iframe class="video-embed" src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" allowfullscreen loading="lazy"></iframe>`);
        else if (link) toast('That does not look like a YouTube link.', true);
      }),
      h('span', { class: 'sep' }),
      tool('Preview', 'Preview', togglePreview));
    const el = h('div', { class: 'field' }, h('span', { class: 'label' }, def.label), def.hint ? h('p', { class: 'hint' }, def.hint) : null,
      h('div', { class: 'md' }, toolbar, ta, preview), bar.el);
    return { el, get: () => ta.value };
  }
};

/* ------------------------------------------------------------ collections */

const COLLECTIONS = {
  posts: {
    label: 'Blog posts', single: 'post', dir: '_posts', view: 'table',
    fields: [
      { name: 'title', label: 'Title', type: 'string', required: true, main: true },
      { name: 'body', label: 'Content', type: 'markdown', main: true, hint: 'Markdown. Use the toolbar for images, videos (any length) and YouTube.' },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'topics', label: 'Categories', type: 'list', hint: 'For example coding, life, gamedev. New names make a new blog filter.' },
      { name: 'description', label: 'Summary', type: 'text', rows: 3, hint: 'One or two sentences for the blog list and link previews.' },
      { name: 'cover', label: 'Cover image', type: 'image', folder: 'assets', hint: 'Used when the post is shared.' },
      { name: 'reading_style', label: 'Reading style', type: 'select', default: 'essay', options: [['essay', 'Essay'], ['technical', 'Technical (wide code, heading links, contents list)']] },
      { name: 'medium_url', label: 'Original Medium link', type: 'string', inputType: 'url' }
    ],
    defaults: { layout: 'post' },
    title: (d) => d.title || '(untitled)',
    sortKey: (e) => dateOf(e.data.date) || e.name.slice(0, 10),
    newPath: (d) => `_posts/${dateOf(d.date) || today()}-${slugify(d.title)}.md`,
    columns: [['Title', (e) => h('span', { class: 'title' }, e.data.title || e.name)],
      ['Date', (e) => h('span', { class: 'nowrap' }, fmtDate(e.data.date || e.name.slice(0, 10)))],
      ['Categories', (e) => [].concat(e.data.topics || []).map((t) => h('span', { class: 'pill' }, t))]]
  },
  gallery: {
    label: 'Photos & videos', single: 'photo or video', dir: '_gallery', view: 'grid',
    fields: [
      { name: 'image', label: 'Photo', type: 'image', folder: 'assets/gallery', hint: 'For a video this is optional: it is shown before the video plays.' },
      { name: 'video', label: 'Video', type: 'video' },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'caption', label: 'Caption', type: 'text', rows: 2 },
      { name: 'location', label: 'Location', type: 'string' }
    ],
    validate: (d) => (d.image || d.video ? '' : 'Add a photo or a video.'),
    title: (d) => d.caption || (d.video ? 'Video' : 'Photo') + ' · ' + fmtDate(d.date),
    sortKey: (e) => (dateOf(e.data.date) || '') + e.name,
    newPath: (d) => `_gallery/${dateOf(d.date) || today()}-${timeStamp()}.md`
  },
  projects: {
    label: 'Projects', single: 'project', dir: '_projects', view: 'table',
    fields: [
      { name: 'title', label: 'Title', type: 'string', required: true, main: true },
      { name: 'description', label: 'One-line description', type: 'string', main: true },
      { name: 'cover', label: 'Cover image', type: 'image', folder: 'assets', hint: 'Leave empty on YouTube projects to use the video thumbnail.' },
      { name: 'tags', label: 'Tags', type: 'list' },
      { name: 'repo_url', label: 'Repository link', type: 'string', inputType: 'url' },
      { name: 'demo_url', label: 'Demo or play link', type: 'string', inputType: 'url' },
      { name: 'video_url', label: 'YouTube link', type: 'string', inputType: 'url' },
      { name: 'order', label: 'Order (lower comes first)', type: 'number' },
      { name: 'featured', label: 'Show on the home page', type: 'boolean' }
    ],
    title: (d) => d.title || '(untitled)',
    sortKey: (e) => String(e.data.order ?? 999).padStart(5, '0') + (e.data.title || ''),
    ascending: true,
    newPath: (d) => `_projects/${slugify(d.title)}.md`,
    columns: [['Title', (e) => h('span', { class: 'title' }, e.data.title || e.name)],
      ['Description', (e) => h('span', { class: 'muted' }, e.data.description || '')],
      ['Order', (e) => e.data.order ?? ''], ['Home page', (e) => (e.data.featured ? 'Yes' : '')]]
  }
};

const DATA_FILES = {
  bio: {
    label: 'Bio', path: '_data/bio.yml',
    fields: [
      { name: 'name', label: 'Name', type: 'string' },
      { name: 'tagline', label: 'Tagline', type: 'text', rows: 2 },
      { name: 'intro', label: 'Intro', type: 'text', rows: 6 },
      { name: 'photo', label: 'Photo', type: 'image', folder: 'assets' },
      { name: 'facts', label: 'Quick facts', type: 'objects', hint: 'Shown under the intro.', fields: [{ name: 'label', label: 'Label' }, { name: 'value', label: 'Value' }] },
      { name: 'email', label: 'Email (shown in the footer)', type: 'string', inputType: 'email' },
      { name: 'links', label: 'Links', type: 'objects', fields: [{ name: 'label', label: 'Label' }, { name: 'url', label: 'URL' }] }
    ]
  },
  settings: {
    label: 'Site settings', path: '_data/settings.yml',
    fields: [
      { name: 'season', label: 'Colour season', type: 'select', default: 'auto', hint: 'Automatic follows each visitor\'s month.',
        options: [['auto', 'Automatic (by month)'], ['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn']] }
    ]
  }
};

async function loadDir(dir, force) {
  if (cache[dir] && !force) return cache[dir];
  const { files } = await api(`/api/admin/content?dir=${encodeURIComponent(dir)}`);
  cache[dir] = files.map((f) => ({ ...f, ...parseDoc(f.text) }));
  return cache[dir];
}

/* ----------------------------------------------------------------- views */

function shell(active, ...content) {
  const nav = (hash, label, extra) => h('a', { href: hash, 'aria-current': active === hash ? 'page' : null }, h('span', {}, label), extra || null);
  const pendingBadge = h('span', { class: 'badge', hidden: true });
  if (status.database) {
    api('/api/admin/comments?status=pending').then((r) => {
      if (r.totals.pending) { pendingBadge.hidden = false; pendingBadge.textContent = r.totals.pending; }
    }).catch(() => {});
  }
  app.className = '';
  app.removeAttribute('aria-busy');
  app.replaceChildren(h('div', { class: 'shell' },
    h('nav', { class: 'side', 'aria-label': 'Admin' },
      h('div', { class: 'side__brand' }, h('img', { src: '/assets/brand/favicon-winter-32.png', alt: '' }), 'Site admin'),
      h('div', { class: 'side__group' }, 'Content'),
      nav('#/posts', 'Blog posts'),
      nav('#/gallery', 'Photos & videos'),
      nav('#/projects', 'Projects'),
      nav('#/videos', 'Video library'),
      h('div', { class: 'side__group' }, 'Visitors'),
      nav('#/comments', 'Comments & reviews', pendingBadge),
      h('div', { class: 'side__group' }, 'Site'),
      nav('#/bio', 'Bio'),
      nav('#/settings', 'Settings'),
      h('div', { class: 'side__foot' },
        h('a', { href: '/', target: '_blank', rel: 'noopener' }, 'View site ↗'),
        h('a', { href: '#', onclick: async (e) => { e.preventDefault(); await api('/api/admin/logout', { method: 'POST' }).catch(() => {}); showLogin(); } }, 'Sign out'))),
    h('main', { class: 'main', id: 'main' }, setupNotice(), ...content)));
}

function setupNotice() {
  const missing = [];
  if (!status.github) missing.push('GitHub (GITHUB_TOKEN and GITHUB_REPO): needed to save posts, photos, projects and bio.');
  if (!status.database) missing.push('Database (D1 binding "DB"): needed for likes, comments and reviews.');
  if (!status.videos) missing.push('Cloudflare Stream (STREAM_ACCOUNT_ID and STREAM_API_TOKEN): needed to upload videos.');
  if (!missing.length) return null;
  return h('div', { class: 'notice notice--warn' }, h('strong', {}, 'Not connected yet. '), 'Follow docs/cloudflare.md in the repository to finish setup:', h('ul', {}, missing.map((m) => h('li', {}, m))));
}

function loading(label = 'Loading…') { return h('div', { class: 'loading' }, h('span', { class: 'spinner' }), label); }
function errorBox(e) { return h('div', { class: 'notice notice--error' }, e.message || String(e)); }

async function viewList(key, active) {
  const col = COLLECTIONS[key];
  const body = h('div', {}, loading());
  const search = h('input', { type: 'search', class: 'input search', placeholder: 'Search…', 'aria-label': 'Search' });
  shell(active, h('div', { class: 'head' }, h('h1', {}, col.label),
    h('div', { class: 'head__actions' }, search,
      h('button', { class: 'btn', onclick: () => viewList(key, active, true), title: 'Reload from GitHub' }, '↻'),
      h('a', { class: 'btn btn--primary', href: `#/${key}/new` }, `+ New ${col.single}`))), body);
  let entries;
  try { entries = await loadDir(col.dir, arguments[2]); }
  catch (e) { body.replaceChildren(errorBox(e)); return; }
  entries = [...entries].sort((a, b) => (col.ascending ? 1 : -1) * col.sortKey(a).localeCompare(col.sortKey(b)));
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = q ? entries.filter((e) => e.text.toLowerCase().includes(q)) : entries;
    if (!shown.length) { body.replaceChildren(h('div', { class: 'empty-state' }, q ? 'Nothing matches.' : `No ${col.label.toLowerCase()} yet.`)); return; }
    const open = (e) => { location.hash = `#/${key}/edit?path=${encodeURIComponent(e.path)}`; };
    if (col.view === 'grid') {
      body.replaceChildren(h('div', { class: 'grid' }, shown.map((e) => h('button', { class: 'tile', type: 'button', onclick: () => open(e) },
        h('div', { class: 'tile__img' },
          e.data.image ? img(e.data.image) : e.data.video ? videoThumb(e.data.video) : h('span', { class: 'muted small' }, 'No image'),
          e.data.video ? h('span', { class: 'tile__play' }, '▶ Video') : null),
        h('div', { class: 'tile__meta' }, h('div', {}, e.data.caption || h('span', { class: 'muted' }, 'No caption')), h('div', { class: 'muted' }, fmtDate(e.data.date)))))));
    } else {
      body.replaceChildren(h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, col.columns.map(([t]) => h('th', {}, t)))),
        h('tbody', {}, shown.map((e) => h('tr', { tabindex: 0, onclick: () => open(e), onkeydown: (ev) => { if (ev.key === 'Enter') open(e); } },
          col.columns.map(([, f]) => h('td', {}, f(e))))))));
    }
  };
  search.addEventListener('input', draw);
  draw();
}

async function viewEdit(key, path, active) {
  const col = COLLECTIONS[key];
  const isNew = !path;
  const body = h('div', {}, loading());
  shell(active, h('a', { class: 'crumb', href: `#/${key}` }, `← ${col.label}`), body);

  let entry = { data: { ...col.defaults }, body: '' };
  if (!isNew) {
    try {
      const entries = await loadDir(col.dir);
      entry = entries.find((e) => e.path === path);
      if (!entry) { const f = await api(`/api/admin/content?path=${encodeURIComponent(path)}`); entry = { path, name: path.split('/').pop(), text: f.text, ...parseDoc(f.text) }; }
    } catch (e) { body.replaceChildren(errorBox(e)); return; }
  }
  const controls = col.fields.map((def) => {
    const value = def.name === 'body' ? entry.body : entry.data[def.name];
    return { def, ...FIELDS[def.type](def, value) };
  });
  const save = h('button', { class: 'btn btn--primary', type: 'submit' }, isNew ? 'Publish' : 'Save');
  const del = isNew ? null : h('button', { class: 'btn btn--danger', type: 'button' }, 'Delete');
  const main = controls.filter((c) => c.def.main || c.def.type === 'markdown');
  const side = controls.filter((c) => !main.includes(c));
  const form = h('form', { class: 'form' },
    h('div', { class: 'head' }, h('h1', {}, isNew ? `New ${col.single}` : col.title(entry.data)), h('div', { class: 'head__actions' }, del, save)),
    main.length ? h('div', { class: 'form-grid' }, h('div', { class: 'form' }, main.map((c) => c.el)), h('aside', {}, side.map((c) => c.el)))
      : h('div', { class: 'card form', style: 'max-width: 40rem' }, side.map((c) => c.el)));
  body.replaceChildren(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = { ...entry.data };
    let text = '';
    for (const c of controls) {
      if (c.def.name === 'body') text = c.get();
      else data[c.def.name] = c.get();
    }
    for (const c of controls) if (c.def.required && !data[c.def.name]) { toast(`${c.def.label} is required.`, true); return; }
    const problem = col.validate && col.validate(data);
    if (problem) { toast(problem, true); return; }
    const target = isNew ? col.newPath(data) : entry.path;
    const doc = buildDoc(data, text);
    if (isNew && (cache[col.dir] || []).some((x) => x.path === target)) { toast('Something with this name already exists. Change the title or date.', true); return; }
    busy(save, true, 'Saving…');
    try {
      await api('/api/admin/content', { method: 'POST', body: {
        message: `${isNew ? 'Create' : 'Update'} ${target}`,
        files: [{ path: target, text: doc }, ...stagedFor(doc)]
      } });
      stagedFor(doc).forEach((f) => pending.delete(f.path));
      const fresh = { path: target, name: target.split('/').pop(), text: doc, ...parseDoc(doc) };
      if (cache[col.dir]) cache[col.dir] = [...cache[col.dir].filter((x) => x.path !== target), fresh];
      toast('Saved. The live site updates in about 2 minutes.');
      location.hash = `#/${key}`;
    } catch (err) { toast(err.message, true); }
    finally { busy(save, false); }
  });
  if (del) del.addEventListener('click', async () => {
    if (!confirm(`Delete “${col.title(entry.data)}”? This cannot be undone here (it stays in GitHub history).`)) return;
    busy(del, true, 'Deleting…');
    try {
      await api('/api/admin/content', { method: 'POST', body: { message: `Delete ${entry.path}`, remove: [entry.path] } });
      if (cache[col.dir]) cache[col.dir] = cache[col.dir].filter((x) => x.path !== entry.path);
      toast('Deleted. The live site updates in about 2 minutes.');
      location.hash = `#/${key}`;
    } catch (err) { toast(err.message, true); busy(del, false); }
  });
}

async function viewData(key, active) {
  const def = DATA_FILES[key];
  const body = h('div', {}, loading());
  shell(active, body);
  let data = {};
  try { data = yaml.load((await api(`/api/admin/content?path=${encodeURIComponent(def.path)}`)).text, { schema: yaml.CORE_SCHEMA }) || {}; }
  catch (e) { body.replaceChildren(errorBox(e)); return; }
  const controls = def.fields.map((f) => ({ def: f, ...FIELDS[f.type](f, data[f.name]) }));
  const save = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Save');
  const form = h('form', { class: 'form' },
    h('div', { class: 'head' }, h('h1', {}, def.label), h('div', { class: 'head__actions' }, save)),
    h('div', { class: 'card form', style: 'max-width: 46rem' }, controls.map((c) => c.el)));
  body.replaceChildren(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = { ...data };
    controls.forEach((c) => { out[c.def.name] = c.get(); });
    const text = dumpYaml(out);
    busy(save, true, 'Saving…');
    try {
      await api('/api/admin/content', { method: 'POST', body: { message: `Update ${def.path}`, files: [{ path: def.path, text }, ...stagedFor(text)] } });
      stagedFor(text).forEach((f) => pending.delete(f.path));
      data = out;
      toast('Saved. The live site updates in about 2 minutes.');
    } catch (err) { toast(err.message, true); }
    finally { busy(save, false); }
  });
}

function videoState(v) {
  if (v.error) return h('span', { style: 'color: var(--danger)' }, 'Failed: ' + v.error);
  if (v.ready) return h('span', {}, ['Ready', v.duration ? ' · ' + fmtDuration(v.duration) : '', v.size ? ' · ' + fmtSize(v.size) : ''].join(''));
  if (v.state === 'pendingupload') return h('span', { class: 'muted' }, 'Upload not finished');
  return h('span', { class: 'muted' }, 'Processing' + (v.progress ? ` ${Math.round(v.progress)}%` : '…'));
}

async function viewVideos(active) {
  const body = h('div', {}, loading());
  const bar = progressBar();
  const upload = h('button', { class: 'btn btn--primary' }, '+ Upload video');
  shell(active, h('div', { class: 'head' }, h('h1', {}, 'Video library'), h('div', { class: 'head__actions' }, upload)),
    h('p', { class: 'muted' }, 'Videos up to 6 hours long, streamed by Cloudflare Stream in the right quality for each viewer. Add one to a post from the post editor, or to the gallery as a new photo or video.'),
    bar.el, body);
  let timer = null;
  const stop = () => { clearTimeout(timer); window.removeEventListener('hashchange', stop); };
  window.addEventListener('hashchange', stop);
  upload.addEventListener('click', async () => {
    const file = await pickFile('video/*');
    if (!file) return;
    upload.disabled = true;
    try {
      await uploadVideo(file, (f) => bar.set(f, `Uploading ${file.name}: ${fmtSize(file.size * f)} of ${fmtSize(file.size)}`));
      bar.set(1, 'Uploaded. Stream is preparing it; this page updates by itself.'); toast('Video uploaded.'); draw();
    } catch (e) { toast(e.message, true); bar.hide(); }
    finally { upload.disabled = false; }
  });
  const draw = async () => {
    clearTimeout(timer);
    try {
      const { videos } = await api('/api/admin/videos');
      if (!videos.length) { body.replaceChildren(h('div', { class: 'empty-state' }, 'No videos yet.')); return; }
      body.replaceChildren(h('div', { class: 'grid' }, videos.map((v) => h('div', { class: 'tile', style: 'cursor: default' },
        h('div', { class: 'tile__img' }, v.ready && v.thumbnail ? h('img', { src: v.thumbnail, alt: '', loading: 'lazy' }) : h('span', { class: 'spinner' })),
        h('div', { class: 'tile__meta' },
          h('div', { title: v.name }, v.name),
          h('div', { class: 'small' }, videoState(v)),
          h('div', { class: 'media__actions', style: 'margin-top:.4rem' },
            v.url ? h('a', { class: 'btn btn--small', href: v.url, target: '_blank', rel: 'noopener' }, 'Watch') : null,
            v.url ? h('button', { class: 'btn btn--small', onclick: () => { navigator.clipboard.writeText(v.url); toast('Player link copied.'); } }, 'Copy link') : null,
            h('button', { class: 'btn btn--small btn--danger', onclick: async (e) => {
              if (!confirm('Delete this video from Stream? Posts or photos that use it will show an empty player.')) return;
              busy(e.currentTarget, true, '…');
              try { await api(`/api/admin/videos?uid=${v.uid}`, { method: 'DELETE' }); toast('Video deleted.'); draw(); }
              catch (err) { toast(err.message, true); }
            } }, 'Delete')))))));
      // Keep checking while Stream is still preparing something.
      if (videos.some((v) => !v.ready && !v.error && v.state !== 'pendingupload')) timer = setTimeout(draw, 8000);
    } catch (e) { body.replaceChildren(errorBox(e)); }
  };
  draw();
}

// A small dialog to pick a stored video (or, with allowUpload, a new file).
function chooseVideo(allowUpload) {
  return new Promise(async (resolve) => {
    const dlg = h('dialog', { style: 'border:1px solid #ccc;border-radius:10px;padding:1.25rem;width:min(40rem,95vw)' });
    const list = h('div', { class: 'grid', style: 'max-height:60vh;overflow:auto;margin:1rem 0' }, loading());
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.append(h('div', { class: 'head', style: 'margin:0' }, h('strong', {}, 'Choose a video'),
      h('div', { class: 'head__actions' },
        allowUpload ? h('button', { class: 'btn btn--primary btn--small', onclick: async () => { const f = await pickFile('video/*'); if (f) close(f); } }, 'Upload new…') : null,
        h('button', { class: 'btn btn--small', onclick: () => close(null) }, 'Cancel'))), list);
    document.body.append(dlg);
    dlg.showModal();
    dlg.addEventListener('cancel', () => close(null));
    try {
      const { videos } = await api('/api/admin/videos');
      const usable = videos.filter((v) => v.url && !v.error && v.state !== 'pendingupload');
      list.replaceChildren(...(usable.length ? usable.map((v) => h('button', { class: 'tile', type: 'button', onclick: () => close(v.url) },
        h('div', { class: 'tile__img' }, v.ready && v.thumbnail ? h('img', { src: v.thumbnail, alt: '', loading: 'lazy' }) : h('span', { class: 'spinner' })),
        h('div', { class: 'tile__meta' }, h('div', {}, v.name), h('div', { class: 'small' }, videoState(v)))))
        : [h('p', { class: 'muted' }, 'No videos in the library yet.')]));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  });
}

function itemLink(item) {
  const [kind, ...rest] = item.split(':');
  const id = rest.join(':');
  if (kind === 'post') return { href: id, label: 'Post: ' + decodeURIComponent(id.split('/').pop().replace(/\.html$/, '').replace(/-/g, ' ')) };
  if (kind === 'photo' || kind === 'video') return { href: '/gallery/', label: 'Gallery: ' + id };
  return { href: '/', label: item };
}

async function viewComments(active, tab = 'pending') {
  const body = h('div', {}, loading());
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  shell(active, h('div', { class: 'head' }, h('h1', {}, 'Comments & reviews')),
    h('p', { class: 'muted' }, 'New comments wait here until you approve them. Reviews are comments with a star rating.'), tabs, body);
  let data;
  try { data = await api(`/api/admin/comments?status=${tab}`); }
  catch (e) { body.replaceChildren(errorBox(e)); return; }
  tabs.replaceChildren(...[['pending', 'Waiting for approval'], ['approved', 'Published']].map(([k, l]) =>
    h('button', { role: 'tab', 'aria-selected': String(k === tab), onclick: () => viewComments(active, k) }, `${l} (${data.totals[k] || 0})`)));
  if (!data.comments.length) { body.replaceChildren(h('div', { class: 'empty-state' }, tab === 'pending' ? 'Nothing waiting. 🎉' : 'No published comments yet.')); return; }
  const act = async (ids, action, btn) => {
    if (action === 'delete' && !confirm(ids.length > 1 ? `Delete ${ids.length} comments?` : 'Delete this comment?')) return;
    busy(btn, true, '…');
    try { await api('/api/admin/comments', { method: 'POST', body: { ids, action } }); viewComments(active, tab); }
    catch (e) { toast(e.message, true); busy(btn, false); }
  };
  const all = data.comments.map((c) => c.id);
  body.replaceChildren(
    h('div', { class: 'head__actions', style: 'margin-bottom:.75rem' },
      tab === 'pending' ? h('button', { class: 'btn btn--small', onclick: (e) => act(all, 'approve', e.currentTarget) }, 'Approve all') : null,
      h('button', { class: 'btn btn--small btn--danger', onclick: (e) => act(all, 'delete', e.currentTarget) }, 'Delete all shown')),
    ...data.comments.map((c) => {
      const link = itemLink(c.item);
      return h('article', { class: 'comment' },
        h('div', { class: 'comment__head' }, h('strong', {}, c.name), c.rating ? h('span', { class: 'stars', 'aria-label': `${c.rating} of 5 stars` }, stars(c.rating)) : null,
          h('span', { class: 'muted small' }, new Date(c.created_at).toLocaleString()),
          h('a', { class: 'small', href: link.href, target: '_blank', rel: 'noopener' }, link.label)),
        h('div', { class: 'comment__body' }, c.body),
        h('div', { class: 'media__actions' },
          tab === 'pending' ? h('button', { class: 'btn btn--small btn--primary', onclick: (e) => act([c.id], 'approve', e.currentTarget) }, 'Approve')
            : h('button', { class: 'btn btn--small', onclick: (e) => act([c.id], 'hide', e.currentTarget) }, 'Unpublish'),
          h('button', { class: 'btn btn--small btn--danger', onclick: (e) => act([c.id], 'delete', e.currentTarget) }, 'Delete')));
    }));
}

/* --------------------------------------------------------------- sign in */

function showLogin() {
  status = null;
  app.className = '';
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Password', placeholder: 'Password' });
  const btn = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Sign in');
  const msg = h('p', { role: 'alert', style: 'color: var(--danger)' });
  const form = h('form', {}, h('h1', {}, 'Site admin'), h('p', {}, 'Sign in to edit your site.'), pw, msg, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(btn, true, 'Signing in…'); msg.textContent = '';
    try { await api('/api/admin/login', { method: 'POST', body: { password: pw.value } }); await start(); }
    catch (err) { msg.textContent = err.message; busy(btn, false); pw.select(); }
  });
  app.replaceChildren(h('div', { class: 'login' }, form));
  pw.focus();
}

/* ---------------------------------------------------------------- router */

async function route() {
  if (!status) return;
  const [path, query] = (location.hash.slice(1) || '/posts').split('?');
  const params = new URLSearchParams(query || '');
  const parts = path.split('/').filter(Boolean);
  const [section, action] = parts;
  const active = '#/' + section;
  window.scrollTo(0, 0);
  if (COLLECTIONS[section]) {
    if (action === 'new') return viewEdit(section, null, active);
    if (action === 'edit') return viewEdit(section, params.get('path'), active);
    return viewList(section, active);
  }
  if (DATA_FILES[section]) return viewData(section, active);
  if (section === 'videos') return viewVideos(active);
  if (section === 'comments') return viewComments(active);
  location.hash = '#/posts';
}

async function start() {
  try {
    const res = await fetch('/api/admin/status', { credentials: 'same-origin' });
    if (res.status === 401) return showLogin();
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      app.className = 'boot';
      app.replaceChildren(h('div', { class: 'notice notice--error', style: 'max-width:36rem' }, data.error || `The admin API is not available (${res.status}). It only works on the Cloudflare copy of the site.`));
      return;
    }
    status = await res.json();
  } catch {
    app.replaceChildren(h('div', { class: 'notice notice--error' }, 'Could not reach the admin API.'));
    return;
  }
  route();
}

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', () => { for (const f of pending.values()) URL.revokeObjectURL(f.url); });
start();
