// Landing page (screens/landing.html): create a deck, pick a template (blank, demos, themes, community,
// shared ?template=<id>), import a file, open a deck by code or link.
// Kept out of the HTML so the page works under the strict CSP (script-src 'self', no inline scripts).
import { mountThemeSwitcher } from '/public/js/core/theme.js';
import { api, toast, esc, copyText, parseDeckToken } from '/public/js/core/api.js';
import { renderThumb, loadCatalog } from '/public/js/render/renderer.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
mountThemeSwitcher($('#theme-switcher'));
let template = 'theme:neon-future';

// ---- recent decks (localStorage, this device only) ----
const RKEY = 'ss_recent';
const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch { return []; } };
const saveRecent = (list) => { try { localStorage.setItem(RKEY, JSON.stringify(list.slice(0, 20))); } catch { /* private mode */ } };
// Only the token, title and a plain editor URL are stored: the edit key lives in the httpOnly cookie the
// create/import response set, so nothing secret sits in localStorage.
function remember(res, title) {
  const editUrl = `/${encodeURIComponent(res.token)}/editor`;
  saveRecent([{ token: res.token, title: title || 'Untitled presentation', editUrl, at: Date.now() }, ...loadRecent().filter((d) => d.token !== res.token)]);
  return editUrl;
}
// Older versions stored ?k= links and the PIN here: scrub them.
saveRecent(loadRecent().filter((d) => d && typeof d.token === 'string').map((d) => ({ token: d.token, title: d.title, editUrl: `/${encodeURIComponent(d.token)}/editor`, at: d.at })));
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
function drawRecent() {
  const list = loadRecent();
  const box = $('#recent');
  if (!list.length) return;
  box.innerHTML = '';
  for (const d of list) {
    const a = document.createElement('a');
    a.href = `/${encodeURIComponent(d.token)}/editor`;
    a.innerHTML = `<span>${esc(d.title)}</span><code class="muted">${esc(d.token)}</code><span class="when">${ago(d.at || Date.now())}</span>`;
    const rm = document.createElement('button');
    rm.className = 'btn icon ghost'; rm.title = 'Forget'; rm.textContent = '✕';
    rm.onclick = (e) => { e.preventDefault(); saveRecent(loadRecent().filter((x) => x.token !== d.token)); a.remove(); };
    a.append(rm);
    box.append(a);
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
// Blank + demos + themes (built-in catalogue) and community templates (GET /api/templates/community),
// filterable by category chip and a search box. `?template=<id>` preselects a shared user template.
const CATS = ['All', 'Blank', 'Business', 'Education', 'Events', 'Marketing', 'Tech', 'Personal', 'Creative', 'Community'];
let chosenName = 'Neon Future';
let activeCat = 'All';
let query = '';
const tiles = new Map(); // id -> { el, cat, text, community }
const box = $('#templates');
const community = { page: 0, pages: 1, loading: false, q: null };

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

function applyFilter() {
  let shown = 0;
  tiles.forEach((t) => {
    const catOk = activeCat === 'All' || (activeCat === 'Community' ? t.community : t.cat === activeCat);
    // Community tiles are already filtered by the server for the current query.
    const qOk = t.community || !query || t.text.includes(query);
    const on = catOk && qOk;
    t.el.classList.toggle('hidden', !on);
    if (on) shown++;
  });
  $('#tpl-empty').classList.toggle('hidden', shown > 0 || community.loading);
  $('#tpl-more').classList.toggle('hidden', !(activeCat === 'All' || activeCat === 'Community') || community.page >= community.pages);
  $$('#tpl-chips .chip').forEach((c) => { c.classList.toggle('on', c.dataset.cat === activeCat); c.setAttribute('aria-selected', String(c.dataset.cat === activeCat)); });
}

function drawChips() {
  const chips = $('#tpl-chips');
  chips.innerHTML = '';
  for (const c of CATS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.cat = c; b.setAttribute('role', 'tab'); b.textContent = c;
    b.onclick = () => { activeCat = c; applyFilter(); };
    chips.append(b);
  }
}

async function loadCommunity({ reset = false } = {}) {
  if (community.loading) return;
  if (reset) {
    community.page = 0; community.pages = 1;
    tiles.forEach((t, k) => { if (t.community && k !== sharedId) { t.el.remove(); tiles.delete(k); } });
  }
  if (community.page >= community.pages) return;
  community.loading = true;
  try {
    const qs = new URLSearchParams({ page: String(community.page + 1), limit: '12' });
    if (query) qs.set('q', query);
    const r = await api(`/api/templates/community?${qs}`);
    community.page = r.page; community.pages = r.pages;
    for (const t of r.items || []) {
      const id = `user:${t.id}`;
      if (tiles.has(id)) continue;
      const deckLike = { settings: t.preview?.settings || {} };
      box.append(tile(id, t.name, `${t.category} · ${t.slides} slide${t.slides === 1 ? '' : 's'}${t.author ? ` · by ${t.author}` : ''}${t.description ? ` · ${t.description}` : ''}`,
        { thumb: thumbOf(deckLike, t.preview?.slide), cat: t.category, community: true, link: shareLink(t.id), badge: 'Community' }));
    }
  } catch { /* community gallery is optional */ }
  community.loading = false;
  applyFilter();
}
$('#tpl-more').onclick = () => loadCommunity();

let searchTimer = null;
$('#tpl-search').addEventListener('input', (e) => {
  query = e.target.value.trim().toLowerCase();
  applyFilter();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadCommunity({ reset: true }), 300);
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
    box.prepend(el);
    choose(sharedId, t.name);
    if (!$('#title').value) $('#title').value = t.name;
  } catch { toast('That shared template was not found (it may have been deleted).', 'error', 5000); }
}

(async () => {
  drawChips();
  try {
    const cat = await loadCatalog();
    box.innerHTML = '';
    // 1. Blank presentation (always first).
    const blank = cat.blank || { id: 'blank', name: 'Blank presentation', description: 'One empty slide, neutral theme' };
    const bph = document.createElement('div'); bph.className = 'blank-ph'; bph.textContent = '＋';
    box.append(tile('blank', blank.name, blank.description, { thumb: bph, cat: 'Blank', badge: 'Blank' }));
    // 2. Demo decks (static JSON: render their first slide as the thumbnail).
    for (const d of cat.demos || []) {
      const t = tile(d.id, d.name, `${d.category && d.category !== 'Other' ? `${d.category} · ` : ''}${d.slides} slides${d.description ? ` · ${d.description}` : ''}`, { cat: d.category || 'Other', badge: d.category && d.category !== 'Other' ? d.category : 'Demo' });
      box.append(t);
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
      box.append(tile(`theme:${th.id}`, th.name, 'Theme · starter deck', { thumb: renderThumb({ id: 't', elements: els }, deck), cat: th.category || 'Theme' }));
    }
    choose(template, chosenName);
  } catch { box.innerHTML = '<div class="muted">Templates unavailable.</div>'; }
  await loadShared();
  applyFilter();
  loadCommunity();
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
