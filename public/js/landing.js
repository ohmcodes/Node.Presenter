// Landing page (screens/landing.html): create a deck, pick a template (blank, demos, themes, community,
// shared ?template=<id>), import a file, open a deck by code or link.
// Kept out of the HTML so the page works under the strict CSP (script-src 'self', no inline scripts).
import { mountThemeSwitcher } from '/public/js/core/theme.js';
import { api, toast, esc, copyText, parseDeckToken } from '/public/js/core/api.js';
import { renderThumb, loadCatalog } from '/public/js/render/renderer.js';
import { loadRecent, saveRecent, rememberRecent, forgetRecent } from '/public/js/editor/recent.js';
import { mountPager, pageSlice, remoteList } from '/public/js/editor/pager.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
mountThemeSwitcher($('#theme-switcher'));
let template = 'theme:neon-future';

// ---- recent decks + "Continue presentation" (localStorage, this device only) ----
// Only the token, title, last-opened time and role are stored (public/js/editor/recent.js): the edit key
// lives in the httpOnly cookie the create/import response set, so nothing secret sits in localStorage.
function remember(res, title) {
  rememberRecent({ token: res.token, title: title || 'Untitled presentation', role: 'editor' });
  return `/${encodeURIComponent(res.token)}/editor`;
}
saveRecent(loadRecent()); // scrub entries from older versions (?k= links, PINs)
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const deckLinks = (token) => {
  const t = encodeURIComponent(token);
  // #edit makes the editor open on the slide editor even if this tab last used the Studio.
  return { editor: `/${t}/editor#edit`, studio: `/${t}/editor#studio`, presenter: `/${t}/presenter`, live: `/${t}/live` };
};
// GET /api/decks/:token/summary, cached per page load. null = the deck no longer exists.
const summaries = new Map();
function summary(token) {
  if (!summaries.has(token)) {
    summaries.set(token, api(`/api/decks/${encodeURIComponent(token)}/summary`).catch((e) => (e.status === 404 ? null : { error: true })));
  }
  return summaries.get(token);
}

async function deleteDeck(d) {
  if (!(await confirmDelete(d.title))) return;
  try {
    await api(`/api/decks/${encodeURIComponent(d.token)}`, { method: 'DELETE' });
    forgetRecent(d.token);
    summaries.delete(d.token);
    toast(`Deleted “${d.title}”`, 'ok');
    drawRecent();
  } catch (e) { toast(`Could not delete: ${e.message}`, 'error'); }
}

function confirmDelete(title) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal glass confirm" role="dialog" aria-modal="true"><h2>Delete this presentation?</h2>
      <p class="confirm-title"></p><p class="muted">Every slide, upload, temp slide and statistic is removed for good, and every open screen (editor, presenter, live) is disconnected. This cannot be undone.</p>
      <div class="confirm-actions"><button class="btn" type="button" data-a="no">Cancel</button><button class="btn danger" type="button" data-a="yes">Delete for good</button></div></div>`;
    back.querySelector('.confirm-title').textContent = title;
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    back.addEventListener('click', (e) => { if (e.target === back) { done(false); return; } const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a === 'yes'); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    back.querySelector('[data-a="no"]').focus();
  });
}

function drawContinue(d) {
  const card = $('#continue');
  if (!d) { card.classList.add('hidden'); return; }
  const L = deckLinks(d.token);
  const pres = d.role === 'presenter';
  card.classList.remove('hidden');
  card.innerHTML = `<div class="cont-thumb"><div class="ph"></div></div>
    <div class="cont-body">
      <div class="cont-kicker">Continue presentation</div>
      <h3 class="cont-title"></h3>
      <p class="muted cont-meta"><code></code> · last opened <span class="when"></span><span class="cont-slides"></span></p>
      <div class="cont-btns">
        <a class="btn${pres ? '' : ' primary'}" href="${L.editor}" title="Slide editor">✎ Editor</a>
        <a class="btn" href="${L.studio}" title="Live studio (Preview → Take → Program)">🎛 Studio</a>
        <a class="btn${pres ? ' primary' : ''}" href="${L.presenter}" title="Presenter console">🎤 Presenter</a>
        <a class="btn" href="${L.live}" target="_blank" rel="noopener" title="Fullscreen projector / TV output (new tab)">📺 Live</a>
      </div>
    </div>`;
  card.querySelector('.cont-title').textContent = d.title;
  card.querySelector('code').textContent = d.token;
  const when = card.querySelector('.when');
  when.textContent = ago(d.at || Date.now());
  when.title = new Date(d.at || Date.now()).toLocaleString();
  summary(d.token).then((s) => {
    if (s === null) {
      const b = document.createElement('b');
      b.className = 'gone-note';
      b.textContent = ' · this deck no longer exists';
      card.querySelector('.cont-meta').append(b);
      card.classList.add('gone');
      return;
    }
    if (!s || s.error) return;
    if (s.title && s.title !== d.title) card.querySelector('.cont-title').textContent = s.title;
    card.querySelector('.cont-slides').textContent = ` · ${s.slides} slide${s.slides === 1 ? '' : 's'}`;
    const th = s.preview?.slide ? thumbOf({ settings: s.preview.settings || {} }, s.preview.slide) : null;
    if (th) card.querySelector('.cont-thumb').replaceChildren(th);
  });
}

function drawRecent() {
  const list = loadRecent().sort((a, b) => (b.at || 0) - (a.at || 0));
  drawContinue(list[0]);
  const box = $('#recent');
  if (!list.length) { box.innerHTML = '<span class="muted">Decks you create or open on this device appear here.</span>'; return; }
  box.innerHTML = '';
  for (const d of list) {
    const row = document.createElement('div');
    row.className = 'recent-row';
    const a = document.createElement('a');
    a.href = deckLinks(d.token).editor;
    a.innerHTML = `<span class="t">${esc(d.title)}</span><code class="muted">${esc(d.token)}</code><span class="when" title="${esc(new Date(d.at || Date.now()).toLocaleString())}">${ago(d.at || Date.now())}</span>`;
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn icon ghost del hidden'; del.title = 'Delete this presentation for good'; del.textContent = '🗑';
    del.onclick = () => deleteDeck(d);
    const rm = document.createElement('button');
    rm.type = 'button'; rm.className = 'btn icon ghost'; rm.title = 'Forget (remove from this list only)'; rm.textContent = '✕';
    rm.onclick = () => { forgetRecent(d.token); drawRecent(); };
    row.append(a, del, rm);
    box.append(row);
    // Delete is offered only where this device holds the edit key (summary.access === 'crew').
    summary(d.token).then((s) => {
      if (s === null) { row.classList.add('gone'); a.title = 'This deck no longer exists'; return; }
      if (s?.access === 'crew') del.classList.remove('hidden');
    });
  }
}

drawRecent();

// ---- create ----
$('#create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#create-btn');
  btn.disabled = true;
  try {
    const title = $('#title').value.trim() || undefined;
    const res = await api('/api/decks', { method: 'POST', body: { title, template } });
    try { sessionStorage.setItem(`ss_key_${res.token}`, res.editKey); } catch { /* ignore */ }
    location.href = remember(res, title || chosenName);
  } catch (err) { toast(`Could not create: ${err.message}`, 'error'); btn.disabled = false; }
});

// ---- template gallery ----
// Blank + demos + themes (built-in catalogue, filtered and paged in the browser) and community templates
// (GET /api/templates/community, paged by the server), filterable by category chip and a search box, with
// a page-size select (10/20/30/50/100, remembered). In "All" and the category chips the built-ins come
// first, then matching community templates. `?template=<id>` preselects a shared user template.
const CATS = ['All', 'Blank', 'Business', 'Education', 'Events', 'Marketing', 'Tech', 'Personal', 'Creative', 'Worship', 'Community'];
let chosenName = 'Neon Future';
let activeCat = 'All';
let query = '';
const tiles = new Map(); // id -> { el, cat, text, community }
const builtins = [];     // ids of built-in tiles, in display order
const box = $('#templates');
// Community results for the current (category, query), loaded from the server in pages of 100.
const community = remoteList({
  fetchPage: (page, limit) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (query) qs.set('q', query);
    if (communityCategory()) qs.set('category', communityCategory());
    return api(`/api/templates/community?${qs}`);
  },
});
let drawSeq = 0;
const pager = mountPager($('#tpl-pager'), { sizeKey: 'ss_tpl_page_size', defaultSize: 20, label: 'templates', onChange: () => draw() });

function choose(id, name) {
  template = id; chosenName = name;
  tiles.forEach((t, k) => t.el.classList.toggle('sel', k === id));
  $('#tpl-chosen').innerHTML = `Template: <b>${esc(name)}</b>`;
}

function tile(id, name, sub, { thumb = null, cat = 'Other', community: isCommunity = false, link = null, badge = null } = {}) {
  const b = document.createElement('div');
  b.className = 'tpl'; b.tabIndex = 0; b.setAttribute('role', 'button');
  b.innerHTML = `<div class="ph"></div><div class="meta"><b>${esc(name)}</b><small>${esc(sub || '')}</small></div>`;
  if (badge) { const c = document.createElement('span'); c.className = 'cat'; c.textContent = badge; b.prepend(c); }
  if (thumb) b.querySelector('.ph').replaceWith(thumb);
  if (link) {
    const l = document.createElement('button');
    l.type = 'button'; l.className = 'btn icon tpl-link'; l.title = 'Copy share link'; l.textContent = '🔗';
    l.onclick = (e) => { e.stopPropagation(); copyText(link, { ok: 'Template link copied' }); };
    b.append(l);
  }
  const pick = () => { choose(id, name); $('#title').focus(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  b.onclick = pick;
  b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
  b.ondblclick = () => { choose(id, name); $('#create-form').requestSubmit(); };
  if (id === template) b.classList.add('sel');
  tiles.set(id, { el: b, cat, text: `${name} ${sub || ''} ${cat}`.toLowerCase(), community: isCommunity });
  return b;
}

const shareLink = (id) => `${location.origin}/?template=${encodeURIComponent(id)}`;

// Thumbnail of a template's first slide (deck JSON may lack ids: give them some).
function thumbOf(deckLike, slide) {
  if (!slide) return null;
  const s = { id: 'p', ...slide, elements: (slide.elements || []).map((e, i) => ({ id: `e${i}`, ...e })) };
  try { return renderThumb(s, deckLike); } catch { return null; }
}

// Built-in tiles matching the chip + search.
function builtinMatches() {
  return builtins.filter((id) => {
    const t = tiles.get(id);
    if (!t) return false;
    if (id === sharedId) return activeCat === 'All' || activeCat === 'Community' || t.cat === activeCat; // always visible
    if (activeCat === 'Community') return false;
    const catOk = activeCat === 'All' || t.cat === activeCat;
    return catOk && (!query || t.text.includes(query));
  });
}
// Does the current chip include community templates, and which server category filter?
const communityWanted = () => activeCat !== 'Blank';
const communityCategory = () => (['All', 'Community'].includes(activeCat) ? '' : activeCat);

function communityTile(t) {
  const id = `user:${t.id}`;
  if (tiles.has(id)) return tiles.get(id).el;
  const deckLike = { settings: t.preview?.settings || {} };
  return tile(id, t.name, `${t.category} · ${t.slides} slide${t.slides === 1 ? '' : 's'}${t.author ? ` · by ${t.author}` : ''}${t.description ? ` · ${t.description}` : ''}`,
    { thumb: thumbOf(deckLike, t.preview?.slide), cat: t.category, community: true, link: shareLink(t.id), badge: 'Community' });
}

// Draw the current page: built-ins first, then community templates, sliced by the pager.
async function draw() {
  const seq = ++drawSeq;
  const local = builtinMatches();
  const { page, limit } = pager;
  const start = (page - 1) * limit, end = start + limit;
  if (communityWanted()) {
    // The community total is unknown until the first request: fetch what this page could need.
    await community.ensure(`${communityCategory()}|${query}`, Math.max(0, start - local.length), Math.max(0, end - local.length));
    if (seq !== drawSeq) return;
  }
  const ctotal = communityWanted() ? community.total : 0;
  const total = local.length + ctotal;
  const st = pager.update({ total });
  if (st.page !== page) { draw(); return; } // page fell off the end (fewer results now)
  const els = pageSlice(local, page, limit).map((id) => tiles.get(id).el);
  for (let i = Math.max(start, local.length); i < Math.min(end, total); i++) {
    const t = community.item(i - local.length);
    if (t) els.push(communityTile(t));
  }
  box.replaceChildren(...els);
  $('#tpl-empty').classList.toggle('hidden', total > 0);
  $$('#tpl-chips .chip').forEach((c) => { c.classList.toggle('on', c.dataset.cat === activeCat); c.setAttribute('aria-selected', String(c.dataset.cat === activeCat)); });
}

function drawChips() {
  const chips = $('#tpl-chips');
  chips.innerHTML = '';
  for (const c of CATS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.cat = c; b.setAttribute('role', 'tab'); b.textContent = c;
    b.onclick = () => { activeCat = c; pager.reset(); draw(); };
    chips.append(b);
  }
}

let searchTimer = null;
$('#tpl-search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); pager.reset(); draw(); }, 250);
});

// A shared template link: /?template=<id>
const sharedId = (() => { const v = new URLSearchParams(location.search).get('template'); return v && /^[a-z0-9]{6,32}$/i.test(v) ? `user:${v}` : null; })();
async function loadShared() {
  if (!sharedId) return;
  try {
    const t = await api(`/api/templates/user/${encodeURIComponent(sharedId.slice(5))}`);
    const el = tile(sharedId, t.name, `Shared template · ${t.category} · ${t.slides} slide${t.slides === 1 ? '' : 's'}${t.author ? ` · by ${t.author}` : ''}`,
      { thumb: thumbOf({ settings: t.deck?.settings || t.preview?.settings || {} }, t.deck?.slides?.[0] || t.preview?.slide), cat: t.category, community: true, link: shareLink(t.id), badge: 'Shared' });
    el.classList.add('shared');
    builtins.unshift(sharedId);
    choose(sharedId, t.name);
    if (!$('#title').value) $('#title').value = t.name;
  } catch { toast('That shared template was not found (it may have been deleted).', 'error', 5000); }
}

(async () => {
  drawChips();
  try {
    const cat = await loadCatalog();
    // 1. Blank presentation (always first).
    const blank = cat.blank || { id: 'blank', name: 'Blank presentation', description: 'One empty slide, neutral theme' };
    const bph = document.createElement('div'); bph.className = 'blank-ph'; bph.textContent = '＋';
    tile('blank', blank.name, blank.description, { thumb: bph, cat: 'Blank', badge: 'Blank' });
    builtins.push('blank');
    // 2. Demo decks (static JSON: render their first slide as the thumbnail).
    for (const d of cat.demos || []) {
      const t = tile(d.id, d.name, `${d.category && d.category !== 'Other' ? `${d.category} · ` : ''}${d.slides} slides${d.description ? ` · ${d.description}` : ''}`, { cat: d.category || 'Other', badge: d.category && d.category !== 'Other' ? d.category : 'Demo' });
      builtins.push(d.id);
      fetch(`/assets/templates/demos/${encodeURIComponent(d.id.slice(5))}.json`).then((r) => r.json()).then((deck) => {
        const th = thumbOf(deck, deck.slides?.[0]);
        if (th) t.querySelector('.ph')?.replaceWith(th);
      }).catch(() => {});
    }
    // 3. Themes (blank deck with that theme).
    const titleL = (cat.layouts || []).find((l) => l.id === 'title');
    for (const th of cat.themes || []) {
      const deck = { settings: { ...th.settings, theme: th.id } };
      const els = (titleL?.slide.elements || []).map((e, i) => ({ id: `e${i}`, ...structuredClone(e) }));
      if (els[0]) els[0].content = esc(th.name);
      if (els[1]) els[1].content = esc(th.description || '');
      tile(`theme:${th.id}`, th.name, 'Theme · starter deck', { thumb: renderThumb({ id: 't', elements: els }, deck), cat: th.category || 'Theme' });
      builtins.push(`theme:${th.id}`);
    }
    choose(template, chosenName);
  } catch { box.innerHTML = '<div class="muted">Templates unavailable.</div>'; }
  await loadShared();
  draw();
})();

// ---- import ----
const drop = $('#drop'), file = $('#file');
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') file.click(); });
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) importFile(e.dataTransfer.files[0]); });
file.addEventListener('change', () => { if (file.files[0]) importFile(file.files[0]); });
async function importFile(f) {
  const bar = $('#progress'), msg = $('#import-msg');
  bar.classList.remove('hidden');
  const set = (p, m) => { bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; if (m) msg.textContent = m; };
  set(0.02, `Importing ${f.name}…`);
  try {
    let res;
    try {
      const io = await import('/public/js/io/io.js');
      res = await io.importFileToNewDeck(f, { title: $('#title').value.trim() || undefined, onProgress: set });
    } catch (err) {
      if (err?.status || !/Failed to fetch dynamically|import/i.test(String(err?.message))) throw err;
      // io.js unavailable: plain multipart upload to the import endpoint.
      const fd = new FormData(); fd.append('file', f);
      res = await api('/api/import', { method: 'POST', body: fd });
    }
    set(1, 'Done — opening the editor…');
    location.href = remember(res, res.title || f.name.replace(/\.[^.]+$/, ''));
  } catch (err) {
    set(0, `Import failed: ${err.message}`);
    toast(`Import failed: ${err.message}`, 'error');
  }
}

// ---- open a deck (code or full link) ----
const openToken = $('#open-token'), openPin = $('#open-pin');
openToken.addEventListener('input', () => {
  // A pasted presenter link may carry ?pin=: move it into the PIN box.
  const pin = openToken.value.match(/[?&]pin=(\d{6})/)?.[1];
  if (pin && !openPin.value) openPin.value = pin;
});
function openDeck(role) {
  const token = parseDeckToken(openToken.value);
  if (!token) { toast('Paste a StageSync link or the deck code (e.g. abcd234xyz).', 'error'); openToken.focus(); return; }
  const pin = role === 'presenter' ? openPin.value.trim().replace(/\D/g, '') : '';
  location.href = `/${encodeURIComponent(token)}/${role}${pin ? `?pin=${pin}` : ''}`;
}
$$('[data-open]').forEach((b) => b.addEventListener('click', () => openDeck(b.dataset.open)));
$('#open-form').addEventListener('submit', (e) => { e.preventDefault(); openDeck('presenter'); });
