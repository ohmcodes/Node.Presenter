// Landing page (screens/landing.html): create a deck, pick a template, import a file, join as presenter.
// Kept out of the HTML so the page works under the strict CSP (script-src 'self', no inline scripts).
import { mountThemeSwitcher } from '/public/js/core/theme.js';
import { api, toast, esc } from '/public/js/core/api.js';
import { renderThumb, loadCatalog } from '/public/js/render/renderer.js';

const $ = (s) => document.querySelector(s);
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
let chosenName = 'Neon Future';
const tiles = new Map();
function choose(id, name) {
  template = id; chosenName = name;
  tiles.forEach((t, k) => t.classList.toggle('sel', k === id));
  $('#tpl-chosen').innerHTML = `Template: <b>${esc(name)}</b>`;
}
function tile(id, name, sub, thumb) {
  const b = document.createElement('button');
  b.className = 'tpl'; b.type = 'button';
  b.innerHTML = `<div class="ph"></div><div class="meta"><b>${esc(name)}</b><small>${esc(sub || '')}</small></div>`;
  if (thumb) b.querySelector('.ph').replaceWith(thumb);
  b.onclick = () => { choose(id, name); $('#title').focus(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  b.ondblclick = () => { choose(id, name); $('#create-form').requestSubmit(); };
  tiles.set(id, b);
  return b;
}
(async () => {
  const box = $('#templates');
  try {
    const cat = await loadCatalog();
    box.innerHTML = '';
    for (const d of cat.demos || []) {
      const t = tile(d.id, d.name, `Demo · ${d.slides} slides${d.description ? ` · ${d.description}` : ''}`);
      box.append(t);
      // Demo decks are static JSON: render their first slide as the thumbnail.
      fetch(`/assets/templates/demos/${d.id.slice(5)}.json`).then((r) => r.json()).then((deck) => {
        const s = deck.slides?.[0];
        if (!s) return;
        const slide = { id: 'p', ...s, elements: (s.elements || []).map((e, i) => ({ id: `e${i}`, ...e })) };
        t.querySelector('.ph').replaceWith(renderThumb(slide, deck));
      }).catch(() => {});
    }
    const titleL = (cat.layouts || []).find((l) => l.id === 'title');
    for (const th of cat.themes || []) {
      const deck = { settings: { ...th.settings, theme: th.id } };
      const els = (titleL?.slide.elements || []).map((e, i) => ({ id: `e${i}`, ...structuredClone(e) }));
      if (els[0]) els[0].content = esc(th.name);
      if (els[1]) els[1].content = esc(th.description || '');
      box.append(tile(`theme:${th.id}`, th.name, 'Theme · blank deck', renderThumb({ id: 't', elements: els }, deck)));
    }
    choose(template, chosenName);
  } catch { box.innerHTML = '<div class="muted">Templates unavailable.</div>'; }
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

// ---- join as presenter ----
$('#join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  // Accept a bare code or a full link.
  const raw = $('#join-token').value.trim();
  const token = (raw.match(/\/([A-Za-z0-9_-]{4,})\/(?:presenter|live|view|editor)/)?.[1]) || raw.replace(/^.*\//, '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!token) return;
  const pin = $('#join-pin').value.trim().replace(/\D/g, '');
  location.href = `/${encodeURIComponent(token)}/presenter${pin ? `?pin=${pin}` : ''}`;
});
