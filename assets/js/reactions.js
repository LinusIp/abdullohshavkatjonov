/* Likes, comments and star reviews. Talks to the site's Cloudflare API (/api/*).
   On a copy of the site without that API (GitHub Pages) it shows nothing. */
(function () {
  'use strict';

  var configPromise = null;
  function config() {
    if (!configPromise) {
      configPromise = fetch('/api/config', { headers: { accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (c) { return c && c.comments ? c : null; })
        .catch(function () { return null; });
    }
    return configPromise;
  }

  function visitor() {
    var key = 'site-visitor';
    try {
      var v = localStorage.getItem(key);
      if (!v) {
        v = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now().toString(36) + 'abcdefghijklmnop');
        localStorage.setItem(key, v);
      }
      return v;
    } catch (e) { return 'anon-' + Date.now().toString(36) + 'xxxxxxxxxxxxxxxx'; }
  }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
    return n;
  }

  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.3 1 5 2.9 1.7-1.9 3-2.9 5-2.9 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
  var BUBBLE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5.5h16v10H9l-5 4v-14z"/></svg>';

  function api(path, body) {
    return fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
          return data;
        });
      });
  }

  function loadThread(id) {
    return api('/api/thread?id=' + encodeURIComponent(id) + '&visitor=' + encodeURIComponent(visitor()));
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function starText(n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }
  function fmt(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function likeButton(id, thread, onChange) {
    var count = el('span', { class: 'react-like__count' });
    var btn = el('button', { type: 'button', class: 'react-like' }, []);
    btn.innerHTML = HEART;
    btn.append(count);
    function draw() {
      btn.setAttribute('aria-pressed', String(thread.liked));
      btn.setAttribute('aria-label', (thread.liked ? 'Unlike' : 'Like') + ' (' + plural(thread.likes, 'like', 'likes') + ')');
      count.textContent = thread.likes;
    }
    btn.addEventListener('click', function () {
      var want = !thread.liked;
      thread.liked = want; thread.likes += want ? 1 : -1; draw();
      btn.classList.toggle('is-pop', want);
      api('/api/like', { id: id, visitor: visitor(), like: want })
        .then(function (r) { thread.likes = r.likes; thread.liked = r.liked; draw(); if (onChange) onChange(); })
        .catch(function () { thread.liked = !want; thread.likes += want ? -1 : 1; draw(); });
    });
    draw();
    return btn;
  }

  var turnstileLoading = null;
  function loadTurnstile() {
    if (!turnstileLoading) {
      turnstileLoading = new Promise(function (resolve, reject) {
        var s = el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true });
        s.onload = function () { resolve(window.turnstile); };
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    return turnstileLoading;
  }

  function commentForm(id, cfg, onSent) {
    var rating = 0;
    var starsBox = el('div', { class: 'react-stars', role: 'radiogroup', 'aria-label': 'Rating (optional)' });
    var starBtns = [1, 2, 3, 4, 5].map(function (n) {
      var b = el('button', { type: 'button', role: 'radio', 'aria-label': plural(n, 'star', 'stars'), text: '★' });
      b.addEventListener('click', function () { rating = rating === n ? 0 : n; drawStars(); });
      starsBox.append(b);
      return b;
    });
    function drawStars() {
      starBtns.forEach(function (b, i) { b.classList.toggle('is-on', i < rating); b.setAttribute('aria-checked', String(i + 1 === rating)); });
    }
    drawStars();
    var uid = 'c' + Math.random().toString(36).slice(2, 8);
    var name = el('input', { id: uid + 'n', type: 'text', maxlength: '60', required: true, autocomplete: 'name' });
    var body = el('textarea', { id: uid + 'b', rows: '4', maxlength: '2000', required: true });
    var trap = el('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', class: 'react-trap', 'aria-hidden': 'true' });
    var human = el('div', { class: 'react-human' });
    var msg = el('p', { class: 'react-msg', role: 'status' });
    var send = el('button', { type: 'submit', class: 'react-send', text: 'Send' });
    var widget = null;
    var form = el('form', { class: 'react-form' }, [
      el('p', { class: 'react-form__title', text: 'Leave a comment or review' }),
      el('div', { class: 'react-field' }, [el('label', { for: uid + 'n', text: 'Name' }), name]),
      el('div', { class: 'react-field' }, [el('label', { for: uid + 'b', text: 'Comment' }), body]),
      el('div', { class: 'react-field' }, [el('span', { class: 'react-label', text: 'Rating (optional)' }), starsBox]),
      trap, human, msg, send
    ]);
    if (cfg.turnstileSiteKey) {
      // Only load the human check once someone starts writing.
      var once = function () {
        form.removeEventListener('focusin', once);
        loadTurnstile().then(function (t) { widget = t.render(human, { sitekey: cfg.turnstileSiteKey, size: 'flexible' }); }).catch(function () {});
      };
      form.addEventListener('focusin', once);
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var token = '';
      if (cfg.turnstileSiteKey) {
        token = window.turnstile && widget != null ? window.turnstile.getResponse(widget) : '';
        if (!token) { msg.textContent = 'Please complete the "I am human" check.'; return; }
      }
      send.disabled = true; msg.textContent = 'Sending…';
      api('/api/comment', { id: id, name: name.value, body: body.value, rating: rating || null, website: trap.value, turnstile: token })
        .then(function () {
          body.value = ''; rating = 0; drawStars();
          msg.textContent = 'Thank you! Your comment will appear once it has been approved.';
          if (onSent) onSent();
        })
        .catch(function (err) { msg.textContent = err.message; })
        .then(function () {
          send.disabled = false;
          if (window.turnstile && widget != null) window.turnstile.reset(widget);
        });
    });
    return form;
  }

  function commentList(thread) {
    if (!thread.comments.length) return el('p', { class: 'react-empty', text: 'No comments yet. Be the first.' });
    return el('ol', { class: 'react-list' }, thread.comments.map(function (c) {
      return el('li', { class: 'react-comment' }, [
        el('div', { class: 'react-comment__head' }, [
          el('strong', { text: c.name }),
          c.rating ? el('span', { class: 'react-comment__stars', 'aria-label': c.rating + ' out of 5 stars', text: starText(c.rating) }) : null,
          el('time', { datetime: c.created_at, text: fmt(c.created_at) })
        ]),
        el('p', { class: 'react-comment__body', text: c.body })
      ]);
    }));
  }

  function summary(thread) {
    var bits = [plural(thread.comments.length, 'comment', 'comments')];
    if (thread.rating.count) bits.push('★ ' + thread.rating.average + ' from ' + plural(thread.rating.count, 'review', 'reviews'));
    return bits.join(' · ');
  }

  // Full block: under blog posts, and inside the gallery viewer's comments panel.
  function mountFull(root, id) {
    return Promise.all([config(), null]).then(function (r) {
      var cfg = r[0];
      if (!cfg) { root.hidden = true; return; }
      return loadThread(id).then(function (thread) {
        var head = el('div', { class: 'react-head' }, [likeButton(id, thread), el('p', { class: 'react-summary', text: summary(thread) })]);
        root.replaceChildren(head, commentList(thread), commentForm(id, cfg));
        root.hidden = false;
      });
    }).catch(function () { root.hidden = true; });
  }

  // Compact row for the gallery viewer: like + comments toggle.
  function mountCompact(root, sheet, id) {
    root.replaceChildren();
    sheet.hidden = true;
    var token = {};
    root._token = token;
    return config().then(function (cfg) {
      if (!cfg || root._token !== token) return;
      return loadThread(id).then(function (thread) {
        if (root._token !== token) return;
        var toggle = el('button', { type: 'button', class: 'react-like react-toggle', 'aria-expanded': 'false' });
        toggle.innerHTML = BUBBLE;
        toggle.append(el('span', { class: 'react-like__count', text: thread.comments.length }));
        toggle.setAttribute('aria-label', 'Comments (' + thread.comments.length + ')');
        toggle.addEventListener('click', function () {
          var open = sheet.hidden;
          sheet.hidden = !open;
          toggle.setAttribute('aria-expanded', String(open));
          if (open) {
            sheet.replaceChildren(el('p', { class: 'react-empty', text: 'Loading…' }));
            var inner = el('div', { class: 'reactions reactions--sheet' });
            mountFull(inner, id).then(function () { sheet.replaceChildren(inner); });
          }
        });
        root.replaceChildren(likeButton(id, thread), toggle);
      });
    }).catch(function () {});
  }

  window.siteReactions = { mountFull: mountFull, mountCompact: mountCompact };

  // Blocks start hidden and only appear once the API has answered.
  Array.prototype.forEach.call(document.querySelectorAll('[data-reactions]'), function (block) {
    mountFull(block, block.getAttribute('data-reactions'));
  });
})();
