// "Add scripture" dialog, shared by the editor (Insert → Scripture…) and the studio scripture picker.
//   openScriptureForm({ token, insertLabel?, onInsert?, onSaved? })
// The user picks a Bible version (NIV, KJV, … or any other tag), book, chapter, verse(s) and types or
// pastes the message. Pasting a whole quote ("… — John 3:16 (NIV)") fills the fields for them.
// Saving stores the verses in the server's scripture bank (POST /api/decks/:token/scripture), so they
// show up in the scripture picker for that version from then on. `onInsert({ reference, version, text, verses })`
// (editor only) is called after a successful save so the caller can place the text on a slide.
// Also exports saveScriptureFromPaste(), used when text is pasted into a slide's text box.
import { api, toast, esc } from './api.js';

const opt = (v, t, sel = false) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
const post = (token, body) => api(`/api/decks/${token}/scripture`, { method: 'POST', body });

// Looks like it holds a verse reference ("John 3:16", "1 Cor 13:4-7")? Cheap pre-check before asking the server.
export const looksLikeScripture = (t) => /(?:^|[\s(—-])(?:[1-3]\s?)?[A-Za-z]{2,}\.?\s+\d{1,3}\s*:\s*\d{1,3}/.test(String(t || '')) && String(t).length < 6000;

// A pasted quote that names its version is saved to the bank without asking. Quiet when it isn't scripture.
export async function saveScriptureFromPaste(token, text) {
  if (!token || !looksLikeScripture(text)) return null;
  try {
    const r = await post(token, { text });
    toast(`Saved ${r.reference} (${r.version.toUpperCase()}) to the scripture bank`, 'ok', 3500);
    return r;
  } catch { return null; } // not parseable or no version tag: nothing to save
}

export async function openScriptureForm({ token, insertLabel = '', onInsert, onSaved, initial = {} } = {}) {
  let versions = []; let books = [];
  try { [versions, books] = await Promise.all([api('/api/bible/versions'), api('/api/bible/books')]); } catch (e) { toast(`Could not load scripture data: ${e.message}`, 'error'); return; }
  let last = initial.version || 'niv';
  try { last = initial.version || localStorage.getItem('ss_bible_add_version') || 'niv'; } catch { /* ignore */ }

  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal glass" role="dialog" aria-modal="true" aria-label="Add scripture" style="width:min(640px,100%);display:grid;gap:10px">
    <div class="row"><h2 class="grow">📖 Add scripture</h2><button class="btn icon" data-close title="Close">✕</button></div>
    <div class="muted" style="font-size:12px">Type or paste a verse. It is saved in your scripture bank so you can pull it up again from the scripture picker.</div>
    <label>Message (paste a whole quote like <i>“… ” John 3:16 NIV</i> and we fill the rest)
      <textarea data-f="text" rows="4" placeholder="For God so loved the world that he gave his one and only Son…" style="width:100%"></textarea></label>
    <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">
      <label>Version<select data-f="version">${versions.map((v) => opt(v.id, v.id.toUpperCase(), v.id === last)).join('')}${opt('__other', 'Other…')}</select></label>
      <label>Book<select data-f="book">${opt('', 'Choose…')}${books.map((b) => opt(b.id, b.name)).join('')}</select></label>
      <label>Chapter<input data-f="chapter" type="number" min="1" max="150" value="1"></label>
      <label>Verse<input data-f="verse" placeholder="16 or 16-17" autocomplete="off"></label>
    </div>
    <label data-row="other" hidden>Other version tag (e.g. ESV, NLT)<input data-f="other" maxlength="16" autocomplete="off"></label>
    <div class="muted" data-out="status" style="font-size:12px;min-height:16px"></div>
    <div class="row" style="gap:8px;justify-content:flex-end">
      <button class="btn" data-close>Cancel</button>
      <button class="btn${onInsert ? '' : ' primary'}" data-act="save">Save to bank</button>
      ${onInsert ? `<button class="btn primary" data-act="insert">${esc(insertLabel || 'Save & insert')}</button>` : ''}
    </div></div>`;
  document.body.appendChild(back);
  const modal = back.querySelector('.modal');
  const f = (k) => modal.querySelector(`[data-f="${k}"]`);
  const status = (m, err = false) => { const s = modal.querySelector('[data-out=status]'); s.textContent = m; s.style.color = err ? 'var(--danger, #ff5c7a)' : ''; };
  const close = () => { back.remove(); window.removeEventListener('keydown', onEsc, true); };
  const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onEsc, true);
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });

  const versionId = () => (f('version').value === '__other' ? f('other').value.trim().toLowerCase() : f('version').value);
  f('version').addEventListener('change', () => { modal.querySelector('[data-row=other]').hidden = f('version').value !== '__other'; });

  if (initial.text) f('text').value = initial.text;
  // Pasted quote → ask the server to read it (no save) and fill version / book / chapter / verse.
  let timer = null;
  async function detect() {
    const text = f('text').value;
    if (!looksLikeScripture(text)) return;
    try {
      const r = await post(token, { text, save: false });
      const p = r.verses[0];
      const book = books.find((b) => b.id === r.book);
      if (book) f('book').value = book.id;
      f('chapter').value = String(p.chapter);
      f('verse').value = r.verses.length > 1 ? `${p.verse}-${r.verses[r.verses.length - 1].verse}` : String(p.verse);
      if (r.version && [...f('version').options].some((o) => o.value === r.version)) f('version').value = r.version;
      else if (r.version) { f('version').value = '__other'; f('other').value = r.version; modal.querySelector('[data-row=other]').hidden = false; }
      f('text').value = r.verses.map((v) => (r.verses.length > 1 ? `${v.verse} ` : '') + v.text).join(' ');
      status(`Read ${r.reference} (${(r.version || '').toUpperCase()}). Check it, then save.`);
    } catch { /* leave what the user typed */ }
  }
  f('text').addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(detect, 60); });

  async function submit(insert) {
    const book = books.find((b) => b.id === f('book').value);
    const version = versionId();
    if (!version) { status('Choose a Bible version', true); return; }
    if (!book) { status('Choose a book', true); return; }
    const verse = f('verse').value.trim();
    if (!/^\d{1,3}(-\d{1,3})?$/.test(verse)) { status('Verse looks like 16 or 16-17', true); return; }
    const ref = `${book.name} ${Number(f('chapter').value) || 1}:${verse}`;
    modal.querySelectorAll('[data-act]').forEach((b) => { b.disabled = true; });
    try {
      const r = await post(token, { text: f('text').value, ref, version });
      try { localStorage.setItem('ss_bible_add_version', version); } catch { /* ignore */ }
      toast(`Saved ${r.reference} (${r.version.toUpperCase()}) to the scripture bank`, 'ok');
      const text = r.verses.map((v) => v.text).join(' ');
      onSaved?.(r);
      close();
      if (insert) onInsert?.({ reference: r.reference, version: r.version, text, verses: r.verses });
    } catch (e) {
      status(e.message, true);
      modal.querySelectorAll('[data-act]').forEach((b) => { b.disabled = false; });
    }
  }
  modal.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'save') submit(false);
    if (act === 'insert') submit(true);
  });
  setTimeout(() => f('text').focus(), 0);
}
