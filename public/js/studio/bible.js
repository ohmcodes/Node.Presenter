// Scripture picker (contract §7). The studio's Temp bin "📖 Scripture" button calls
//   openBiblePicker({ sync, deck, onInsert })
// The crew picks a version, then a book / chapter / verse range (or types a reference such as
// "jn 3:16-18", or searches keywords when the version is downloaded for offline use). The picker
// previews the passage, splits long passages over several slides, builds temp slides from one of the
// scripture temp-slide layouts (assets/templates/temp-slides.json, elements tagged props.slot =
// reference | verse | version) and adds them to deck.tempSlides with deck:replace (crew).
// "Add & take now" then puts the first new slide on air (studio:temp).
import { api, deckUrl, toast, esc, uid } from '../core/api.js';
import { openScriptureForm } from '../core/scriptureForm.js';

const STYLE_ID = 'ss-bible-css';
const CSS = `
.bb-modal { width: min(980px, 100%); display: grid; gap: 12px; }
.bb-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.bb-grid label, .bb-opts label { display: grid; gap: 4px; font-size: 12px; color: var(--muted); }
.bb-grid select, .bb-grid input, .bb-opts select { width: 100%; min-width: 0; }
.bb-ref { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: center; }
.bb-ref input { font-size: 16px; }
.bb-status { font-size: 12px; min-height: 16px; color: var(--muted); }
.bb-status.ok { color: var(--ok, #39d98a); }
.bb-status.err { color: var(--danger, #ff5c7a); }
.bb-search { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
.bb-results { max-height: 160px; overflow: auto; display: grid; gap: 4px; }
.bb-results button { text-align: left; border: 1px solid var(--border); background: var(--bg-2); color: var(--text); border-radius: var(--radius-sm); padding: 6px 8px; cursor: pointer; font: 13px var(--font-ui); }
.bb-results button:hover { border-color: var(--accent); }
.bb-results b { color: var(--accent); margin-right: 6px; }
.bb-preview { max-height: 260px; overflow: auto; padding: 12px 14px; background: var(--bg-2); border: 1px solid var(--border); border-radius: var(--radius-sm); line-height: 1.55; }
.bb-preview h3 { margin: 0 0 6px; font-size: 15px; color: var(--accent); }
.bb-preview sup { color: var(--accent); margin-right: 3px; font-size: 11px; }
.bb-preview .bb-cut { display: block; margin: 8px 0; border-top: 1px dashed var(--border); font-size: 11px; color: var(--muted); padding-top: 4px; }
.bb-opts { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.bb-opts .chk { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text); }
.bb-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; align-items: center; }
@media (max-width: 720px) { .bb-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
`;

function injectCss() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

const opt = (value, text, sel = false) => `<option value="${esc(value)}"${sel ? ' selected' : ''}>${esc(text)}</option>`;
const newId = () => uid() + uid().slice(0, 4);

// "John 3:16-18", "Genesis 1:31-2:3", "Psalm 23:1" from a list of verses (one book).
export function referenceOf(verses) {
  if (!verses?.length) return '';
  const a = verses[0]; const z = verses[verses.length - 1];
  const book = a.book === 'Psalms' && a.chapter === z.chapter ? 'Psalm' : a.book;
  if (a.chapter === z.chapter) return a.verse === z.verse ? `${book} ${a.chapter}:${a.verse}` : `${book} ${a.chapter}:${a.verse}-${z.verse}`;
  return `${book} ${a.chapter}:${a.verse}-${z.chapter}:${z.verse}`;
}

// Rough text-fit estimate for a stage text box (stage px).
function linesNeeded(text, w, fs) {
  const perLine = Math.max(8, Math.floor(w / (fs * 0.53)));
  return text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
}
function fits(text, box, fs) {
  const lh = box.lineHeight || 1.3;
  return linesNeeded(text, box.w, fs) * fs * lh <= box.h;
}
// Largest font size (≤ base, ≥ 45% of base) at which the text fits.
export function fitFont(text, box) {
  const base = box.fontSize || 56;
  for (let fs = base; fs >= Math.round(base * 0.45); fs -= 2) if (fits(text, box, fs)) return fs;
  return Math.round(base * 0.45);
}

const plainOf = (verses, numbers) => verses.map((v) => (numbers ? `${v.verse} ` : '') + v.text).join(' ');

// Split verses into slide-sized chunks. per = 'auto' or a number of verses per slide.
export function splitVerses(verses, box, per = 'auto', numbers = false) {
  if (per !== 'auto') {
    const n = Math.max(1, Number(per) || 1);
    const out = [];
    for (let i = 0; i < verses.length; i += n) out.push(verses.slice(i, i + n));
    return out;
  }
  const minFs = Math.round((box.fontSize || 56) * 0.8); // auto keeps text at ≥ 80% of the layout size
  const out = [];
  let cur = [];
  for (const v of verses) {
    const next = [...cur, v];
    if (cur.length && !fits(plainOf(next, numbers), box, minFs)) { out.push(cur); cur = [v]; } else cur = next;
  }
  if (cur.length) out.push(cur);
  return out;
}

function verseHtml(verses, numbers) {
  return verses.map((v) => (numbers ? `<sup>${v.verse}</sup>` : '') + esc(v.text)).join(' ');
}

// Build one temp slide from a style (temp-slides.json entry) and a chunk of verses.
export function buildScriptureSlide(style, chunk, version, { numbers = false, part = null } = {}) {
  const ref = referenceOf(chunk);
  const short = String(version.id || '').toUpperCase();
  const slide = structuredClone(style?.slide || fallbackStyle().slide);
  slide.id = newId();
  slide.title = `${ref} (${short})${part ? ` ${part}` : ''}`;
  slide.notes = `${ref}, ${version.name}. Added from the scripture picker.`;
  slide.layout = slide.layout || 'temp-scripture';
  for (const el of slide.elements) {
    el.id = newId();
    const slot = el.props?.slot;
    if (slot === 'reference') el.content = esc(ref);
    else if (slot === 'version') el.content = esc(String(el.content || '').replace(/<[^>]+>/g, '').length <= 6 ? short : version.name.toUpperCase());
    else if (slot === 'verse') {
      el.content = verseHtml(chunk, numbers);
      el.style = { ...el.style, fontSize: fitFont(plainOf(chunk, numbers), { w: el.w - 2 * (el.style?.padding || 0), h: el.h - 2 * (el.style?.padding || 0), fontSize: el.style?.fontSize || 56, lineHeight: el.style?.lineHeight || 1.3 }) };
    }
  }
  // Licensed versions (YouVersion) must show their copyright text with the verses.
  if (version.copyright) {
    slide.elements.push({ id: newId(), type: 'text', x: 160, y: 1016, w: 1600, h: 56, rotate: 0, z: 9, opacity: 1, style: { valign: 'middle', align: 'center', fontFamily: 'var(--deck-font-body)', color: 'var(--deck-muted)', fontSize: 18, lineHeight: 1.2 }, content: esc(version.copyright), props: { slot: 'copyright' }, animations: [] });
  }
  return slide;
}

// Used when the template catalogue can't be loaded.
function fallbackStyle() {
  const text = (x, y, w, h, slot, fontSize, extra = {}) => ({ id: '', type: 'text', x, y, w, h, rotate: 0, z: 2, opacity: 1, style: { valign: 'middle', align: 'center', fontFamily: 'var(--deck-font-body)', color: 'var(--deck-text)', fontSize, ...extra }, content: '', props: { slot }, animations: [] });
  return { id: 'scripture-basic', name: 'Basic', slide: { title: '', hidden: false, section: null, notes: '', layout: 'temp-scripture', background: null, transition: null, canvas: null, duration: null, elements: [
    text(160, 140, 1600, 100, 'reference', 64, { fontFamily: 'var(--deck-font-heading)', fontWeight: 700, color: 'var(--deck-accent)' }),
    text(200, 300, 1520, 520, 'verse', 60, { lineHeight: 1.35 }),
    text(160, 860, 1600, 60, 'version', 32, { color: 'var(--deck-muted)', letterSpacing: 6 }),
  ] } };
}

const verseBox = (style) => {
  const el = (style?.slide || fallbackStyle().slide).elements.find((e) => e.props?.slot === 'verse');
  return { w: el.w - 2 * (el.style?.padding || 0), h: el.h - 2 * (el.style?.padding || 0), fontSize: el.style?.fontSize || 56, lineHeight: el.style?.lineHeight || 1.3 };
};

// Add slides to the temp bin through deck:replace; on 'stale' refresh the deck once and retry.
async function addToTempBin(sync, deck, slides) {
  // Presenters can't replace the deck; the server adds slides for them (temp:add) and returns the final ids.
  if (sync.access !== 'crew') {
    const ack = await sync.emit('temp:add', { slides });
    if (ack?.ok && Array.isArray(ack.ids)) slides.forEach((s, i) => { if (ack.ids[i]) s.id = ack.ids[i]; });
    return ack;
  }
  let base = sync.deck || deck;
  for (let attempt = 0; attempt < 2; attempt++) {
    const next = { ...base, tempSlides: [...(base.tempSlides || []), ...slides] };
    const ack = await sync.emit('deck:replace', { deck: next, baseVersion: sync.deckVersion });
    if (ack?.ok) { sync.noteVersion?.(ack.version); return ack; }
    if (ack?.error !== 'stale' || attempt) return ack;
    try {
      const latest = await api(deckUrl(sync.token));
      sync.deckVersion = Math.max(sync.deckVersion || 0, latest.version || 0, Number(ack.version) || 0);
      base = latest.deck;
    } catch (e) { return { ok: false, error: e.message }; }
  }
  return { ok: false, error: 'stale' };
}

export async function openBiblePicker({ sync, deck, onInsert } = {}) {
  injectCss();
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal glass bb-modal" role="dialog" aria-modal="true" aria-label="Scripture">
    <div class="row"><h2 class="grow">📖 Scripture</h2><button class="btn icon" data-close title="Close">✕</button></div>
    <div class="muted" data-loading>Loading…</div></div>`;
  document.body.appendChild(back);
  const modal = back.querySelector('.modal');
  let closed = false;
  const close = () => { closed = true; back.remove(); window.removeEventListener('keydown', onEsc, true); };
  const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onEsc, true);
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });

  let versions; let books; let styles = [];
  try {
    [versions, books] = await Promise.all([api('/api/bible/versions'), api('/api/bible/books')]);
    try {
      const cat = await api('/api/templates');
      styles = (cat.tempSlides || []).filter((t) => (t.slide?.elements || []).some((e) => e.props?.slot === 'verse'));
    } catch { /* fallback style below */ }
  } catch (e) {
    modal.querySelector('[data-loading]').textContent = `Could not load scripture data: ${e.message}`;
    return;
  }
  if (closed) return;
  if (!styles.length) styles = [fallbackStyle()];
  let lastVersion = 'kjv';
  try { lastVersion = localStorage.getItem('ss_bible_version') || (versions.find((v) => v.offline)?.id) || 'kjv'; } catch { /* ignore */ }
  let lastStyle = styles[0].id;
  try { lastStyle = localStorage.getItem('ss_bible_style') || lastStyle; } catch { /* ignore */ }

  modal.innerHTML = `
    <div class="row"><h2 class="grow">📖 Scripture</h2><button class="btn icon" data-close title="Close">✕</button></div>
    <div class="bb-grid">
      <label>Version<select data-f="version">${versions.map((v) => opt(v.id, `${v.id.toUpperCase()} · ${v.name} (${v.offline ? 'offline' : v.online ? 'online' : 'download needed'})`, v.id === lastVersion)).join('')}</select></label>
      <label>Book<select data-f="book">${opt('', 'Choose…')}${books.map((b) => opt(b.id, b.name)).join('')}</select></label>
      <label>Chapter<select data-f="chapter" disabled></select></label>
      <div class="row" style="gap:6px;align-items:end">
        <label class="grow">From<select data-f="from" disabled></select></label>
        <label class="grow">To<select data-f="to" disabled></select></label>
      </div>
    </div>
    <div class="bb-ref">
      <input data-f="ref" placeholder="or type a reference: John 3:16-18, 1 Cor 13:4-7, Psalm 23" aria-label="Reference" autocomplete="off" spellcheck="false">
      <button class="btn" data-act="lookup">Look up</button>
    </div>
    <div class="bb-status" data-out="status"></div>
    <div class="bb-search" data-out="searchRow">
      <input data-f="q" placeholder="Keyword search: e.g. shepherd still waters" aria-label="Keyword search">
      <button class="btn" data-act="search">Search</button>
    </div>
    <div class="bb-results" data-out="results"></div>
    <div class="bb-preview" data-out="preview"><span class="muted">Pick a passage to preview it here.</span></div>
    <div class="bb-opts">
      <label>Style<select data-f="style">${styles.map((s) => opt(s.id, s.name, s.id === lastStyle)).join('')}</select></label>
      <label>Verses per slide<select data-f="per">${opt('auto', 'Auto (fit text)', true)}${[1, 2, 3, 4, 6].map((n) => opt(n, String(n))).join('')}</select></label>
      <label class="chk"><input type="checkbox" data-f="numbers"> Verse numbers</label>
      <span class="grow"></span>
    </div>
    <div class="bb-actions">
      <span class="muted grow" data-out="count"></span>
      ${sync.access === 'crew' ? `<button class="btn" data-act="bank" title="Type or paste a verse (e.g. NIV) into your scripture bank">➕ Add verse</button>` : ''}
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" data-act="add" disabled>Add to temp bin</button>
      <button class="btn live" data-act="take" disabled title="Add the slides and put the first one on air">Add &amp; take now</button>
    </div>`;

  const f = (k) => modal.querySelector(`[data-f="${k}"]`);
  const out = (k) => modal.querySelector(`[data-out="${k}"]`);
  const setStatus = (msg, cls = '') => { const s = out('status'); s.textContent = msg; s.className = `bb-status ${cls}`; };
  let chapterVerses = [];  // verses of the selected chapter (for the From/To selects)
  let passage = null;      // { reference, version, verses } currently previewed
  let seq = 0;

  const version = () => versions.find((v) => v.id === f('version').value) || versions[0];
  const style = () => styles.find((s) => s.id === f('style').value) || styles[0];

  function updateSearchRow() {
    const offline = !!version().offline || version().bank > 0 || !!version().searchable;
    out('searchRow').classList.toggle('hidden', !offline);
    if (!offline) out('results').innerHTML = '';
  }

  function chunks() {
    if (!passage) return [];
    return splitVerses(passage.verses, verseBox(style()), f('per').value, f('numbers').checked);
  }

  function render() {
    const p = out('preview');
    if (!passage) { p.innerHTML = '<span class="muted">Pick a passage to preview it here.</span>'; out('count').textContent = ''; }
    else {
      const parts = chunks();
      let prevCh = null;
      const num = (v) => { const s = v.chapter !== prevCh ? `${v.chapter}:${v.verse}` : String(v.verse); prevCh = v.chapter; return s; };
      p.innerHTML = `<h3>${esc(passage.reference)} · ${esc(passage.version.name)}</h3>${parts.map((c, i) => `${i ? `<span class="bb-cut">Slide ${i + 1}</span>` : ''}${c.map((v) => `<sup>${num(v)}</sup>${esc(v.text)} `).join('')}`).join('')}`;
      out('count').textContent = `${passage.verses.length} verse${passage.verses.length > 1 ? 's' : ''} → ${parts.length} slide${parts.length > 1 ? 's' : ''}`;
    }
    modal.querySelector('[data-act="add"]').disabled = !passage;
    modal.querySelector('[data-act="take"]').disabled = !passage;
  }

  async function lookup(ref, { fromSelects = false } = {}) {
    const my = ++seq;
    if (!ref.trim()) { passage = null; setStatus(''); render(); return null; }
    setStatus('Looking up…');
    try {
      const r = await api(`/api/bible/passage?version=${encodeURIComponent(version().id)}&ref=${encodeURIComponent(ref)}`);
      if (my !== seq || closed) return null;
      passage = r;
      setStatus(`✓ ${r.reference} · ${r.verses.length} verse${r.verses.length > 1 ? 's' : ''}${r.version.offline ? ' · offline' : ''}${r.version.copyright ? ` · ${r.version.copyright}` : ''}`, 'ok');
      if (!fromSelects) { f('ref').value = r.reference; await syncSelects(r); }
      render();
      return r;
    } catch (e) {
      if (my !== seq || closed) return null;
      passage = null;
      setStatus(e.message, 'err');
      render();
      return null;
    }
  }

  // Load a whole chapter to fill the From/To selects.
  async function loadChapter(bookId, chapter) {
    const b = books.find((x) => x.id === bookId);
    if (!b) return [];
    try {
      const r = await api(`/api/bible/passage?version=${encodeURIComponent(version().id)}&ref=${encodeURIComponent(`${b.name} ${chapter}`)}`);
      return r.verses;
    } catch (e) { setStatus(e.message, 'err'); return []; }
  }

  function fillChapters(bookId, sel) {
    const b = books.find((x) => x.id === bookId);
    f('chapter').innerHTML = b ? Array.from({ length: b.chapters }, (_, i) => opt(i + 1, String(i + 1), i + 1 === sel)).join('') : '';
    f('chapter').disabled = !b;
  }
  function fillVerses(list, from, to) {
    chapterVerses = list;
    const o = list.map((v) => v.verse);
    f('from').innerHTML = o.map((n) => opt(n, String(n), n === from)).join('');
    f('to').innerHTML = o.map((n) => opt(n, String(n), n === to)).join('');
    f('from').disabled = f('to').disabled = !o.length;
  }

  // After a typed lookup, point the selects at the passage (single-chapter passages only).
  async function syncSelects(r) {
    const first = r.verses[0]; const last = r.verses[r.verses.length - 1];
    const b = books.find((x) => x.name === first.book);
    if (!b) return;
    f('book').value = b.id;
    fillChapters(b.id, first.chapter);
    if (first.chapter !== last.chapter) { fillVerses([], 0, 0); return; }
    const list = await loadChapter(b.id, first.chapter);
    if (!closed) fillVerses(list, first.verse, last.verse);
  }

  async function fromSelects(changed) {
    const b = books.find((x) => x.id === f('book').value);
    if (!b) return;
    if (changed === 'book') fillChapters(b.id, 1);
    const ch = Number(f('chapter').value) || 1;
    if (changed === 'book' || changed === 'chapter' || changed === 'version') {
      const list = await loadChapter(b.id, ch);
      if (closed) return;
      fillVerses(list, list[0]?.verse, list[list.length - 1]?.verse);
    }
    let from = Number(f('from').value); let to = Number(f('to').value);
    if (!from || !to) return;
    if (to < from) { if (changed === 'from') { to = from; f('to').value = String(to); } else { from = to; f('from').value = String(from); } }
    const ref = `${b.name} ${ch}:${from}-${to}`;
    f('ref').value = referenceOf([{ book: b.name, chapter: ch, verse: from }, { book: b.name, chapter: ch, verse: to }]);
    await lookup(ref, { fromSelects: true });
  }

  let typeTimer = null;
  f('ref').addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(() => lookup(f('ref').value), 450); });
  f('ref').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(typeTimer); lookup(f('ref').value); } });
  f('book').addEventListener('change', () => fromSelects('book'));
  f('chapter').addEventListener('change', () => fromSelects('chapter'));
  f('from').addEventListener('change', () => fromSelects('from'));
  f('to').addEventListener('change', () => fromSelects('to'));
  f('version').addEventListener('change', () => {
    try { localStorage.setItem('ss_bible_version', f('version').value); } catch { /* ignore */ }
    updateSearchRow();
    if (f('ref').value.trim()) lookup(f('ref').value, { fromSelects: true });
    if (f('book').value && f('chapter').value) loadChapter(f('book').value, Number(f('chapter').value)).then((list) => { if (!closed && list.length) fillVerses(list, Number(f('from').value) || list[0].verse, Number(f('to').value) || list[list.length - 1].verse); });
  });
  f('style').addEventListener('change', () => { try { localStorage.setItem('ss_bible_style', f('style').value); } catch { /* ignore */ } render(); });
  f('per').addEventListener('change', render);
  f('numbers').addEventListener('change', render);

  async function search() {
    const q = f('q').value.trim();
    if (!q) return;
    out('results').innerHTML = '<span class="muted">Searching…</span>';
    try {
      const r = await api(`/api/bible/search?version=${encodeURIComponent(version().id)}&q=${encodeURIComponent(q)}&limit=50`);
      out('results').innerHTML = r.results.length
        ? `${r.results.map((x) => `<button data-ref="${esc(x.reference)}"><b>${esc(x.reference)}</b>${esc(x.text)}</button>`).join('')}${r.total > r.results.length ? `<span class="muted">Showing ${r.results.length} of ${r.total}</span>` : ''}`
        : '<span class="muted">No verses found.</span>';
    } catch (e) { out('results').innerHTML = `<span class="bb-status err">${esc(e.message)}</span>`; }
  }
  f('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  out('results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ref]');
    if (b) { f('ref').value = b.dataset.ref; lookup(b.dataset.ref); }
  });

  modal.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'lookup') { clearTimeout(typeTimer); lookup(f('ref').value); }
    if (act === 'search') search();
    if (act === 'bank') {
      openScriptureForm({ token: sync.token, initial: { version: version().id }, onSaved: (r) => {
        // Refresh the version list (new counts / new versions), then look the verse up.
        api('/api/bible/versions').then((vs) => {
          versions = vs;
          f('version').innerHTML = versions.map((v) => opt(v.id, `${v.id.toUpperCase()} · ${v.name} (${v.offline ? 'offline' : v.online ? 'online' : v.bank ? `${v.bank} saved` : 'add verses'})`, v.id === r.version)).join('');
          updateSearchRow();
          f('ref').value = r.reference;
          lookup(r.reference);
        }).catch(() => {});
      } });
      return;
    }
    if (act !== 'add' && act !== 'take') return;
    if (!passage) return;
    const parts = chunks();
    const slides = parts.map((c, i) => buildScriptureSlide(style(), c, passage.version, { numbers: f('numbers').checked, part: parts.length > 1 ? `${i + 1}/${parts.length}` : null }));
    modal.querySelectorAll('[data-act="add"],[data-act="take"]').forEach((x) => { x.disabled = true; });
    const ack = await addToTempBin(sync, deck, slides);
    if (!ack?.ok) {
      toast(`Could not add the scripture slides: ${ack?.error || 'unknown error'}`, 'error', 5000);
      render();
      return;
    }
    toast(`Added ${slides.length} scripture slide${slides.length > 1 ? 's' : ''} to the temp bin`, 'ok');
    if (act === 'take') {
      const r = sync.access === 'crew' ? await sync.emit('studio:temp', { slideId: slides[0].id }) : await sync.emit('nav:goto', { slideId: slides[0].id, temp: true });
      if (!r?.ok) toast(`Added, but could not take it live: ${r?.error || 'unknown error'}`, 'error', 5000);
    }
    close();
    onInsert?.(slides);
  });

  updateSearchRow();
  render();
  setTimeout(() => f('ref').focus(), 0);
}
