// Template gallery modal: presentations (new deck from Blank / demo / community template, or add its
// slides here), backgrounds (category chips incl. ▶ animated, try-on), layouts, themes (try-on), text
// styles, graphics and the deck's media. Each tab has a default action; callers can pass onPick to use
// the gallery as a picker instead.
import { renderThumb, createStage } from '../render/renderer.js';
import { api, toast } from '../core/api.js';
import { sanitizeSvg } from '../render/sanitize.js';
import { store, withNewIds, blankSlide, clone } from './state.js';
import { ops } from './ops.js';
import { h, modal, toggle } from './ui.js';
import { mountPager, pageSlice, remoteList } from './pager.js';

const TABS = [['presentations', 'Presentations'], ['backgrounds', 'Backgrounds'], ['layouts', 'Layouts'], ['themes', 'Themes'], ['textStyles', 'Text styles'], ['graphics', 'Graphics'], ['media', 'Media']];

const sample = (els, extra = {}) => ({ id: 'preview', elements: els.map((e, i) => ({ id: `p${i}`, rotate: 0, z: 1, opacity: 1, props: {}, animations: [], style: {}, content: '', ...e })), ...extra });

export function applyTheme(theme) {
  store.editSettings({ ...clone(theme.settings || {}), theme: theme.id });
}

export function applyTextStyle(preset, els = store.selectedEls().filter((e) => e.type === 'text' || e.type === 'shape')) {
  if (!els.length) {
    ops.add('text', { w: 1200, h: 220, content: 'Your text', style: { fontSize: 110, align: 'center', valign: 'middle', ...clone(preset.style), textStyle: preset.id } });
    return;
  }
  store.editSlide(() => {
    for (const e of els) {
      // Reset look-related keys, keep layout keys (size, alignment) chosen by the user.
      for (const k of ['fontFamily', 'fontWeight', 'italic', 'underline', 'color', 'effect', 'effectColor', 'effectColor2', 'letterSpacing', 'shadow', 'curve']) delete e.style[k];
      Object.assign(e.style, clone(preset.style), { textStyle: preset.id });
    }
  }, { elIds: els.map((e) => e.id) });
}

export function insertGraphic(g) {
  if (g.category === 'icons') return ops.add('icon', { w: 200, h: 200, style: { color: 'var(--deck-accent)' }, props: { name: g.id.replace(/^icon-/, '') } });
  const vb = (g.svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 100 100').split(/\s+/).map(Number);
  const ratio = vb[2] / vb[3] || 1;
  const w = ratio >= 1 ? 600 : Math.round(600 * ratio), hh = ratio >= 1 ? Math.round(600 / ratio) : 600;
  return ops.add('svg', { w, h: hh, style: { color: 'var(--deck-accent)' }, props: { graphic: g.id } });
}

export function insertMedia(item, at) {
  const t = String(item.type || '');
  const kind = t.startsWith('video/') ? 'video' : t.startsWith('audio/') ? 'audio' : 'image';
  const base = at ? { x: Math.round(at.x - 400), y: Math.round(at.y - 225) } : {};
  if (kind === 'audio') return ops.add('audio', { ...base, w: 600, h: 80, props: { src: item.url, autoplay: true, loop: false, muted: false, controls: true } });
  if (kind === 'video') return ops.add('video', { ...base, w: 1280, h: 720, style: { radius: 16 }, props: { src: item.url, fit: 'contain', autoplay: true, loop: true, muted: true, controls: false } });
  return ops.add('image', { ...base, w: 800, h: 450, style: { radius: 12 }, props: { src: item.url, fit: 'contain', alt: item.name || '' } });
}

export function openGallery(tab = 'backgrounds', { onPick = null, title = 'Template gallery' } = {}) {
  const cat = store.catalog || {};
  let stage = null;           // try-on preview stage (backgrounds / themes)
  let disposers = [];         // per-tab cleanup
  const m = modal(title, { wide: true, onClose: () => { stage?.destroy(); stage = null; } });
  const tabsEl = h('div.tabs');
  const content = h('div.gallery-grid.scroll');
  let deckDefault = false;
  const extras = h('div.gallery-extras');
  const tryon = h('div.tryon.hidden');
  m.body.append(tabsEl, extras, tryon, content);

  const pick = (kind, value) => {
    if (onPick) { onPick(kind, value); m.close(); return; }
    defaults[kind]?.(value);
    if (kind !== 'textStyles') m.close();
  };

  const defaults = {
    backgrounds: (b) => {
      const bg = { type: 'template', value: b.id };
      if (deckDefault) store.editSettings({ background: bg });
      else store.editSlide((s) => { s.background = bg; });
    },
    layouts: (l) => {
      const i = store.deck.slides.findIndex((s) => s.id === store.slideId);
      const ns = withNewIds(blankSlide(clone(l.slide)));
      store.editDeck((d) => { d.slides.splice(i + 1, 0, ns); });
      store.selectSlide(ns.id, false);
    },
    themes: applyTheme,
    textStyles: (t) => applyTextStyle(t),
    graphics: insertGraphic,
    media: (item) => insertMedia(item),
  };

  const tile = (label, preview, onClick, sub, { badge = null, data = {} } = {}) => {
    const t = h('button.g-tile', { title: label, ...data }, h('div.g-prev', {}, preview), h('div.g-label', {}, h('span', { text: label }), sub ? h('small.muted', { text: sub }) : null));
    if (badge) t.append(h('span.g-badge', { text: badge }));
    t.addEventListener('click', onClick);
    return t;
  };

  // Category chips + search box above a grid. items: [{ el, cat, text }]. Returns { refresh }.
  function chipFilter(cats, items, { labels = {}, onChange = null, search = true } = {}) {
    let active = 'All';
    let q = '';
    const chips = h('div.chips');
    const input = search ? h('input.g-search', { type: 'search', placeholder: 'Search…', 'aria-label': 'Search' }) : null;
    const apply = () => {
      chips.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === active));
      for (const it of items()) it.el.classList.toggle('hidden', !((active === 'All' || it.cat === active || (active === 'Community' && it.community)) && (!q || it.text.includes(q))));
      onChange?.({ active, q });
    };
    for (const c of ['All', ...cats]) chips.append(h('button.chip', { 'data-c': c, text: labels[c] || c, on: { click: () => { active = c; apply(); } } }));
    input?.addEventListener('input', () => { q = input.value.trim().toLowerCase(); apply(); });
    extras.append(chips, input ? h('div.grow') : null, input);
    return { refresh: apply, get active() { return active; }, get q() { return q; } };
  }

  // ---- try-on: preview a background / theme on the current slide before applying ------------------
  // Hover a tile → preview it. Click → keep it as the candidate (Apply / Cancel). Double-click → apply.
  function mountTryOn(kind) {
    const slide = store.currentSlide() || { id: '__empty', elements: [] };
    const host = h('div.tryon-stage');
    const name = h('b', { text: 'Current' });
    const hint = h('span.muted', { text: kind === 'themes' ? 'Hover a theme to try it on this slide. Click to choose, then Apply.' : 'Hover a background to try it on this slide. Click to choose, then Apply.' });
    const applyBtn = h('button.btn.primary', { text: 'Apply', disabled: true });
    const cancelBtn = h('button.btn', { text: 'Cancel', disabled: true });
    tryon.replaceChildren(host, h('div.tryon-side', {}, h('div.panel-title', { text: 'Try on' }), name, hint, h('div.row', {}, cancelBtn, applyBtn)));
    tryon.classList.remove('hidden');
    stage?.destroy();
    stage = createStage(host, {});
    let chosen = null;
    const show = (item) => {
      let s = slide, d = store.deck;
      if (item && kind === 'backgrounds') s = { ...slide, background: { type: 'template', value: item.id } };
      if (item && kind === 'themes') d = { ...store.deck, settings: { ...store.deck.settings, ...clone(item.settings || {}), theme: item.id } };
      stage.render(s, { ...d, settings: { ...d.settings, mode: 'slides' } }, {});
      name.textContent = item ? item.name : 'Current';
    };
    show(null);
    applyBtn.onclick = () => { if (chosen) pick(kind, chosen); };
    cancelBtn.onclick = () => { chosen = null; applyBtn.disabled = cancelBtn.disabled = true; content.querySelectorAll('.g-tile.chosen').forEach((t) => t.classList.remove('chosen')); show(null); };
    return {
      hover: (item) => show(item),
      leave: () => show(chosen),
      choose: (item, tileEl) => {
        chosen = item; applyBtn.disabled = cancelBtn.disabled = false;
        content.querySelectorAll('.g-tile.chosen').forEach((t) => t.classList.remove('chosen'));
        tileEl?.classList.add('chosen');
        show(item);
      },
    };
  }
  const tryTile = (t, item, tr) => {
    t.addEventListener('mouseenter', () => tr.hover(item));
    t.addEventListener('focus', () => tr.hover(item));
    t.addEventListener('mouseleave', () => tr.leave());
    t.addEventListener('dblclick', () => tr.choose(item, t) || pick(t.dataset.kind, item));
    return t;
  };

  const render = {
    presentations() {
      renderPresentations({ extras, content, tile, chipFilter, close: () => m.close(), dispose: (fn) => disposers.push(fn) });
    },
    backgrounds() {
      if (!onPick) extras.append(toggle('Apply as deck default (all slides without their own background)', deckDefault, (v) => { deckDefault = v; }));
      const tr = mountTryOn('backgrounds');
      const items = [];
      for (const b of cat.backgrounds || []) {
        const animated = !!b.animated || b.category === 'animated';
        const t = tile(b.name, renderThumb(sample([], { background: { type: 'template', value: b.id } }), store.deck), () => tr.choose(b, t),
          `${b.category}${b.tone ? ` · ${b.tone}` : ''}`, { badge: animated ? '▶' : null, data: { 'data-kind': 'backgrounds' } });
        if (animated) t.title = `${b.name} (animated)`;
        tryTile(t, b, tr);
        content.append(t);
        items.push({ el: t, cat: b.category, text: `${b.name} ${b.category} ${b.tone || ''}`.toLowerCase() });
      }
      const cats = [...new Set((cat.backgrounds || []).map((b) => b.category))].sort((a, b) => (a === 'animated' ? -1 : b === 'animated' ? 1 : a.localeCompare(b)));
      chipFilter(cats, () => items, { labels: { animated: '▶ animated' } }).refresh();
    },
    layouts() {
      for (const l of cat.layouts || []) content.append(tile(l.name, renderThumb(sample(l.slide.elements || [], { background: l.slide.background || null }), store.deck), () => pick('layouts', l)));
    },
    themes() {
      const tr = mountTryOn('themes');
      const titleL = (cat.layouts || []).find((l) => l.id === 'title');
      const items = [];
      for (const t of cat.themes || []) {
        const deck = { ...store.deck, settings: { ...store.deck.settings, ...t.settings, theme: t.id } };
        const s = sample(titleL ? clone(titleL.slide.elements) : [], {});
        if (s.elements[0]) s.elements[0].content = t.name;
        const el = tile(t.name, renderThumb(s, deck), () => tr.choose(t, el), t.description, { data: { 'data-kind': 'themes' } });
        tryTile(el, t, tr);
        content.append(el);
        items.push({ el, cat: t.category || 'Other', text: `${t.name} ${t.description || ''} ${t.category || ''}`.toLowerCase() });
      }
      const cats = [...new Set(items.map((i) => i.cat))];
      chipFilter(cats.length > 1 ? cats : [], () => items).refresh();
    },
    textStyles() {
      extras.replaceChildren(h('span.muted', { text: store.selectedEls().some((e) => e.type === 'text') ? 'Click a style to apply it to the selected text.' : 'Click a style to insert a new text box with it.' }));
      for (const t of cat.textStyles || []) {
        const s = sample([{ type: 'text', x: 60, y: 240, w: 1800, h: 600, content: t.name, style: { fontSize: 200, align: 'center', valign: 'middle', ...t.style, textStyle: t.id } }]);
        content.append(tile(t.name, renderThumb(s, store.deck), () => pick('textStyles', t)));
      }
    },
    graphics() {
      const cats = [...new Set((cat.graphics || []).map((g) => g.category))];
      let active = cats[0];
      const sub = h('div.tabs.sub');
      const fill = () => {
        content.innerHTML = '';
        sub.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === active));
        for (const g of (cat.graphics || []).filter((x) => x.category === active)) {
          const p = h('div.g-svg');
          const svg = sanitizeSvg(g.svg);
          if (svg) p.append(svg);
          content.append(tile(g.name, p, () => pick('graphics', g)));
        }
      };
      cats.forEach((c) => sub.append(h('button.tab', { 'data-c': c, text: c, on: { click: () => { active = c; fill(); } } })));
      extras.replaceChildren(sub);
      fill();
    },
    media() {
      const items = store.deck.media || [];
      if (!items.length) content.append(h('div.empty.muted', { text: 'No uploads yet — use Insert → Image / Video / Audio or drop files on the canvas.' }));
      for (const it of items) {
        const t = String(it.type);
        const prev = t.startsWith('image/') ? h('img', { src: it.url, alt: '', loading: 'lazy' }) : h('div.g-svg', { text: t.startsWith('video/') ? '🎬' : t.startsWith('audio/') ? '🔊' : '📄' });
        content.append(tile(it.name || it.id, prev, () => pick('media', it), `${Math.round((it.size || 0) / 1024)} KB`));
      }
    },
  };

  const show = (key) => {
    tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === key));
    content.innerHTML = '';
    extras.replaceChildren();
    tryon.classList.add('hidden');
    stage?.destroy(); stage = null;
    disposers.forEach((fn) => fn()); disposers = [];
    render[key]?.();
  };
  for (const [k, label] of TABS) {
    if (onPick && onPick.only && !onPick.only.includes(k)) continue;
    if (onPick && k === 'presentations') continue;
    tabsEl.append(h('button.tab', { 'data-k': k, text: label, on: { click: () => show(k) } }));
  }
  show(tab);
  return m;
}

// ---- Presentations tab: start a new deck (Blank, demos, community) or add a template's slides here ----
const DECK_CATS = ['Blank', 'Business', 'Education', 'Events', 'Marketing', 'Tech', 'Personal', 'Creative', 'Worship', 'Community'];

async function templateDeck(id) {
  if (id.startsWith('demo:')) return fetch(`/assets/templates/demos/${encodeURIComponent(id.slice(5))}.json`).then((r) => (r.ok ? r.json() : null));
  if (id.startsWith('user:')) return (await api(`/api/templates/user/${encodeURIComponent(id.slice(5))}`)).deck;
  return null;
}

function thumbFrom(settings, slide) {
  if (!slide) return h('div.g-svg', { text: '▦' });
  return renderThumb({ id: 'p', ...slide, elements: (slide.elements || []).map((e, i) => ({ id: `e${i}`, rotate: 0, z: 1, opacity: 1, props: {}, animations: [], style: {}, content: '', ...e })) }, { settings: settings || {} });
}

// Built-ins (Blank + demos) are filtered and paged here; community templates are paged by the server
// (GET /api/templates/community, pages of 100) and follow the built-ins in "All" and the category chips.
// Page size 10/20/30/50/100 is shared with the landing page (localStorage ss_tpl_page_size).
function renderPresentations({ extras, content, tile, chipFilter, close, dispose }) {
  const cat = store.catalog || {};
  const builtins = [];   // { el, id, cat, text }
  const communityEls = new Map(); // template id -> tile
  let selected = null;
  const info = h('span.muted.grow', { text: 'Choose a template.' });
  const openBtn = h('button.btn.primary', { text: 'Open as new presentation', disabled: true });
  const addBtn = h('button.btn', { text: 'Add its slides to this deck', disabled: true });
  const saveBtn = h('button.btn.ghost', { text: '★ Save this deck as a template…', on: { click: () => { close(); import('./usertemplates.js').then((mod) => mod.openSaveTemplate()); } } });
  const bar = h('div.row.g-actions', {}, info, saveBtn, addBtn, openBtn);
  const pagerHost = h('div.g-pager');
  let qt = null, lastQ = '', lastCat = 'All', seq = 0;
  const pager = mountPager(pagerHost, { sizeKey: 'ss_tpl_page_size', defaultSize: 20, label: 'templates', onChange: () => draw() });
  // chipFilter hides nothing itself (empty item list): draw() pages the filtered list instead.
  const filter = chipFilter(DECK_CATS, () => [], {
    onChange: ({ active, q }) => {
      if (q !== lastQ) { lastQ = q; clearTimeout(qt); qt = setTimeout(() => { pager.reset(); draw(); }, 250); return; }
      if (active !== lastCat) { lastCat = active; pager.reset(); }
      draw();
    },
  });
  extras.after(bar);
  content.after(pagerHost);

  const communityCategory = () => (['All', 'Community'].includes(filter.active) ? '' : filter.active);
  const community = remoteList({
    fetchPage: (page, limit) => {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (filter.q) qs.set('q', filter.q);
      if (communityCategory()) qs.set('category', communityCategory());
      return api(`/api/templates/community?${qs}`);
    },
  });

  const select = (id, name, el) => {
    selected = { id, name };
    content.querySelectorAll('.g-tile.chosen').forEach((t) => t.classList.remove('chosen'));
    el.classList.add('chosen');
    info.textContent = `Selected: ${name}`;
    openBtn.disabled = false;
    addBtn.disabled = id === 'blank' ? false : !/^(demo|user):/.test(id);
  };
  const make = (id, name, preview, sub, { badge = null } = {}) => {
    const el = tile(name, preview, () => select(id, name, el), sub, { badge });
    el.addEventListener('dblclick', () => { select(id, name, el); openBtn.click(); });
    if (selected?.id === id) el.classList.add('chosen');
    return el;
  };
  const addBuiltin = (id, name, preview, sub, c) => {
    const el = make(id, name, preview, sub);
    builtins.push({ el, id, cat: c, text: `${name} ${sub || ''} ${c}`.toLowerCase() });
    return el;
  };
  const communityTile = (t) => {
    if (!communityEls.has(t.id)) communityEls.set(t.id, make(`user:${t.id}`, t.name, thumbFrom(t.preview?.settings, t.preview?.slide), `${t.category} · ${t.slides} slides${t.author ? ` · by ${t.author}` : ''}`, { badge: '★' }));
    return communityEls.get(t.id);
  };

  const blank = cat.blank || { id: 'blank', name: 'Blank presentation', description: 'One empty slide, neutral theme' };
  addBuiltin('blank', blank.name, h('div.g-blank', { text: '＋' }), blank.description, 'Blank');
  for (const d of cat.demos || []) {
    const el = addBuiltin(d.id, d.name, h('div.g-svg', { text: '▦' }), `${d.category || 'Other'} · ${d.slides} slides`, d.category || 'Other');
    templateDeck(d.id).then((deck) => { if (deck?.slides?.[0]) el.querySelector('.g-prev').replaceChildren(thumbFrom(deck.settings, deck.slides[0])); }).catch(() => {});
  }

  async function draw() {
    const my = ++seq;
    const active = filter.active, q = filter.q;
    const local = active === 'Community' ? [] : builtins.filter((b) => (active === 'All' || b.cat === active) && (!q || b.text.includes(q)));
    const wantCommunity = active !== 'Blank';
    const { page, limit } = pager;
    const start = (page - 1) * limit, end = start + limit;
    if (wantCommunity) {
      await community.ensure(`${communityCategory()}|${q}`, Math.max(0, start - local.length), Math.max(0, end - local.length));
      if (my !== seq) return;
    }
    const total = local.length + (wantCommunity ? community.total : 0);
    const st = pager.update({ total });
    if (st.page !== page) { draw(); return; }
    const els = pageSlice(local, page, limit).map((b) => b.el);
    for (let i = Math.max(start, local.length); i < Math.min(end, total); i++) {
      const t = community.item(i - local.length);
      if (t) els.push(communityTile(t));
    }
    content.replaceChildren(...(els.length ? els : [h('div.empty.muted', { text: 'No templates match.' })]));
    content.scrollTop = 0;
  }
  filter.refresh();

  // The action bar and the pager live outside the grid: the caller removes them on tab change.
  dispose(() => { bar.remove(); pagerHost.remove(); clearTimeout(qt); seq++; });

  openBtn.onclick = async () => {
    if (!selected) return;
    // Open the tab now (popup blockers allow it only in the click handler), navigate once created.
    const w = window.open('', '_blank');
    try {
      const res = await api('/api/decks', { method: 'POST', body: { template: selected.id, title: selected.id.startsWith('user:') ? selected.name : undefined } });
      const url = `/${encodeURIComponent(res.token)}/editor`;
      if (w) w.location.href = url; else location.href = url;
      close();
    } catch (e) { w?.close(); toast(`Could not create: ${e.message}`, 'error'); }
  };
  addBtn.onclick = async () => {
    if (!selected) return;
    try {
      const slides = selected.id === 'blank' ? [{}] : ((await templateDeck(selected.id))?.slides || []);
      if (!slides.length) { toast('That template has no slides', 'error'); return; }
      const fresh = slides.map((s) => withNewIds(blankSlide(clone(s))));
      const i = store.temp ? store.deck.slides.length - 1 : store.deck.slides.findIndex((s) => s.id === store.slideId);
      store.editDeck((d) => { d.slides.splice(i + 1, 0, ...fresh); });
      store.selectSlide(fresh[0].id, false);
      toast(`Added ${fresh.length} slide${fresh.length === 1 ? '' : 's'}`, 'ok');
      close();
    } catch (e) { toast(`Could not add slides: ${e.message}`, 'error'); }
  };
}
