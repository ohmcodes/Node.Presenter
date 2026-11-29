// Import / export dialogs (used by the editor via dynamic import) and a landing-page helper.
//   openImport(sync, { mode })      → Promise<result | null>
//   openExport(sync, { slideId })   → Promise<void>  (slideId = slide for "PNG of current slide")
//   importFileToNewDeck(file, { title, onProgress }) → Promise<{ token, editKey, pin, urls }>
// PDFs are rendered to PNG in the browser with pdf.js (/vendor/pdfjs) and uploaded as images, so
// they keep full visual fidelity. Everything else is parsed on the server (routes/import.js).
import { api, toast, esc } from '../core/api.js';
import { tokenFromPath } from '../core/sync.js';

const PDFJS = '/vendor/pdfjs/pdf.min.mjs';
const PDFJS_WORKER = '/vendor/pdfjs/pdf.worker.min.mjs';
const RENDERER = '/public/js/render/renderer.js';
const PAGE_W = 1920;
const BATCH = 8;            // pages per upload request (keeps requests well under the size cap)
const MAX_PDF_PAGES = 500;

const ACCEPT = '.pptx,.ppsx,.potx,.pptm,.ppt,.pps,.odp,.key,.pdf,.md,.markdown,.txt,.stagesync,.json,.png,.jpg,.jpeg,.gif,.webp,.svg';
const isPdf = (f) => /\.pdf$/i.test(f?.name || '') || f?.type === 'application/pdf';

function ensureCss() {
  if (document.getElementById('io-css')) return;
  const l = document.createElement('link');
  l.id = 'io-css'; l.rel = 'stylesheet'; l.href = '/public/css/io.css';
  document.head.appendChild(l);
}

const tokenOf = (sync) => sync?.token || tokenFromPath();
function keyHeaders(token, key) {
  const h = {};
  try { const k = key || sessionStorage.getItem(`ss_key_${token}`); if (k) h['x-edit-key'] = k; } catch { /* storage blocked */ }
  return h;
}

// ---- Modal shell ------------------------------------------------------------------
function modal(title, html, { onClose } = {}) {
  ensureCss();
  const back = document.createElement('div');
  back.className = 'modal-backdrop io-backdrop';
  back.innerHTML = `<div class="modal glass io-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header class="io-head"><h3>${esc(title)}</h3><button type="button" class="btn ghost icon io-x" aria-label="Close">✕</button></header>
    <div class="io-body">${html}</div></div>`;
  let busy = false;
  const close = () => {
    if (busy) return;
    back.remove();
    removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  back.querySelector('.io-x').addEventListener('click', close);
  addEventListener('keydown', onKey, true);
  document.body.appendChild(back);
  return { root: back, $: (s) => back.querySelector(s), close, setBusy: (b) => { busy = b; back.classList.toggle('busy', b); } };
}

// ---- Upload helpers ----------------------------------------------------------------
// XHR (not fetch) because upload progress events are needed for big decks.
function xhrForm(url, form, { headers = {}, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.withCredentials = true;
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => {
      let data = null;
      try { data = JSON.parse(x.responseText); } catch { /* not json */ }
      if (x.status >= 200 && x.status < 300) resolve(data || {});
      else reject(Object.assign(new Error(data?.error || `Upload failed (${x.status})`), { status: x.status, data }));
    };
    x.onerror = () => reject(new Error('Network error during upload.'));
    x.send(form);
  });
}

// Render every PDF page to a PNG blob 1920 px wide (plus its text as speaker notes).
export async function renderPdfPages(file, { width = PAGE_W, onProgress } = {}) {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    if (doc.numPages > MAX_PDF_PAGES) throw new Error(`PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES}).`);
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); // transparent PDFs → white paper
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      let notes = '';
      try { notes = (await page.getTextContent()).items.map((it) => it.str + (it.hasEOL ? '\n' : '')).join('').trim(); } catch { /* text optional */ }
      pages.push({ blob, name: `page-${String(i).padStart(3, '0')}.png`, notes });
      page.cleanup();
      onProgress?.(i / doc.numPages, `Rendering page ${i} / ${doc.numPages}`);
    }
    return pages;
  } finally {
    doc.destroy();
  }
}

// Upload rendered pages in batches; the first batch uses `mode`, later ones append.
async function uploadPages(token, pages, { mode = 'append', key, onProgress } = {}) {
  let added = 0; let firstSlideId = null;
  for (let i = 0; i < pages.length; i += BATCH) {
    const chunk = pages.slice(i, i + BATCH);
    const form = new FormData();
    form.append('mode', i === 0 ? mode : 'append');
    form.append('background', '#ffffff');
    form.append('notes', JSON.stringify(chunk.map((p) => p.notes || '')));
    for (const p of chunk) form.append('files', p.blob, p.name);
    const r = await xhrForm(`/api/decks/${token}/import-images`, form, {
      headers: keyHeaders(token, key),
      onProgress: (f) => onProgress?.((i + f * chunk.length) / pages.length, `Uploading pages ${i + 1}–${i + chunk.length} / ${pages.length}`),
    });
    added += r.added || 0;
    firstSlideId ||= r.firstSlideId;
  }
  return { added, firstSlideId };
}

// Import one file into an existing deck.
export async function importIntoDeck(token, file, { mode = 'append', onProgress } = {}) {
  if (isPdf(file)) {
    const pages = await renderPdfPages(file, { onProgress: (f, msg) => onProgress?.(f * 0.6, msg) });
    return uploadPages(token, pages, { mode, onProgress: (f, msg) => onProgress?.(0.6 + f * 0.4, msg) });
  }
  const form = new FormData();
  form.append('mode', mode);
  form.append('file', file, file.name);
  return xhrForm(`/api/decks/${token}/import`, form, { headers: keyHeaders(token), onProgress: (f) => onProgress?.(f * 0.9, f < 1 ? 'Uploading…' : 'Converting on the server…') });
}

// Landing page: create a new deck from a file. PDFs are rendered client-side for full fidelity
// (POST /api/import also accepts PDFs, but only as text slides).
export async function importFileToNewDeck(file, { title, onProgress } = {}) {
  if (isPdf(file)) {
    const created = await api('/api/decks', { method: 'POST', body: { title: title || file.name.replace(/\.[^.]+$/, '') } });
    try { sessionStorage.setItem(`ss_key_${created.token}`, created.editKey); } catch { /* ignore */ }
    const pages = await renderPdfPages(file, { onProgress: (f, msg) => onProgress?.(f * 0.6, msg) });
    await uploadPages(created.token, pages, { mode: 'replace', key: created.editKey, onProgress: (f, msg) => onProgress?.(0.6 + f * 0.4, msg) });
    return created;
  }
  const form = new FormData();
  if (title) form.append('title', title);
  form.append('file', file, file.name);
  const res = await xhrForm('/api/import', form, { onProgress: (f) => onProgress?.(f * 0.9, f < 1 ? 'Uploading…' : 'Converting on the server…') });
  try { sessionStorage.setItem(`ss_key_${res.token}`, res.editKey); } catch { /* ignore */ }
  return res;
}

// ---- Import dialog ---------------------------------------------------------------------
export function openImport(sync, { mode = 'append' } = {}) {
  const token = tokenOf(sync);
  return new Promise((resolve) => {
    let result = null;
    const m = modal('Import slides', `
      <label class="io-drop" tabindex="0">
        <input type="file" accept="${ACCEPT}" hidden>
        <strong>Drop a file here</strong> or <u>browse</u>
        <small>PowerPoint (.pptx .ppsx .ppt), Keynote (.key), OpenDocument (.odp), PDF, Markdown, images, StageSync (.stagesync / .json)</small>
      </label>
      <div class="io-modes" role="radiogroup" aria-label="Import mode">
        <label><input type="radio" name="io-mode" value="append" ${mode !== 'replace' ? 'checked' : ''}> Append after existing slides</label>
        <label><input type="radio" name="io-mode" value="replace" ${mode === 'replace' ? 'checked' : ''}> Replace all slides</label>
      </div>
      <div class="io-progress" hidden><div class="io-bar"><i></i></div><span class="io-status"></span></div>
      <p class="io-hint">.ppt, .key and other legacy formats are converted with LibreOffice on the server. Fonts that aren't installed fall back to similar ones.</p>`,
    { onClose: () => resolve(result) });

    const input = m.$('input[type=file]');
    const drop = m.$('.io-drop');
    const bar = m.$('.io-bar i');
    const status = m.$('.io-status');
    const progress = (f, msg) => { m.$('.io-progress').hidden = false; bar.style.width = `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`; if (msg) status.textContent = msg; };

    async function run(file) {
      if (!file) return;
      const chosen = m.$('input[name=io-mode]:checked')?.value || 'append';
      if (chosen === 'replace' && !confirm('Replace every slide in this deck with the imported file?')) return;
      m.setBusy(true);
      progress(0, `Reading ${file.name}…`);
      try {
        result = await importIntoDeck(token, file, { mode: chosen, onProgress: progress });
        progress(1, 'Done');
        toast(`Imported ${result.added ?? 0} slide${result.added === 1 ? '' : 's'} from ${file.name}`, 'ok');
        (result.warnings || []).slice(0, 3).forEach((w) => toast(w, 'warn', 6000));
        m.setBusy(false);
        m.close();
      } catch (e) {
        m.setBusy(false);
        progress(0, '');
        m.$('.io-progress').hidden = true;
        toast(e.message || 'Import failed', 'error', 6000);
      }
    }

    input.addEventListener('change', () => run(input.files[0]));
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
    for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
    drop.addEventListener('drop', (e) => run(e.dataTransfer?.files?.[0]));
  });
}

// ---- Export dialog -----------------------------------------------------------------------
const FORMATS = [
  { id: 'pptx', label: 'PowerPoint', ext: '.pptx', hint: 'Text, shapes, images, video, notes, transitions' },
  { id: 'odp', label: 'OpenDocument', ext: '.odp', hint: 'LibreOffice Impress (converted on the server)' },
  { id: 'pdf', label: 'PDF', ext: '.pdf', hint: 'Opens a print view: choose “Save as PDF”' },
  { id: 'html', label: 'Offline player', ext: '.zip', hint: 'Standalone HTML player with media and fonts' },
  { id: 'stagesync', label: 'StageSync', ext: '.stagesync', hint: 'Full backup incl. media, re-importable' },
  { id: 'json', label: 'JSON', ext: '.json', hint: 'Raw deck data (media stays online)' },
  { id: 'png', label: 'PNG of slide', ext: '.png', hint: 'Current slide as an image (best effort)' },
];

async function deckOf(sync, token) {
  if (sync?.deck) return sync.deck;
  return (await api(`/api/decks/${token}`, { headers: keyHeaders(token) })).deck;
}

async function downloadExport(token, format) {
  const res = await fetch(`/api/decks/${token}/export/${format}`, { credentials: 'same-origin', headers: keyHeaders(token) });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error || msg; } catch { /* not json */ }
    throw new Error(msg);
  }
  const cd = res.headers.get('content-disposition') || '';
  const name = decodeURIComponent((/filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd) || [])[1] || `presentation.${format}`);
  saveBlob(await res.blob(), name);
  const warn = res.headers.get('x-export-warnings');
  if (warn) decodeURIComponent(warn).split(' | ').slice(0, 3).forEach((w) => toast(w, 'warn', 6000));
}

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

const slug = (s) => String(s || 'presentation').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'presentation';
const stepsOf = (s) => (s?.elements || []).reduce((n, e) => n + (e.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);

export function openExport(sync, { slideId } = {}) {
  const token = tokenOf(sync);
  return new Promise((resolve) => {
    const m = modal('Export', `<div class="io-formats">${FORMATS.map((f) => `
      <button type="button" class="btn io-format" data-format="${f.id}">
        <b>${esc(f.label)} <span>${esc(f.ext)}</span></b><small>${esc(f.hint)}</small>
      </button>`).join('')}</div>
      <div class="io-progress" hidden><div class="io-bar indeterminate"><i></i></div><span class="io-status"></span></div>`,
    { onClose: () => resolve() });

    m.root.querySelectorAll('.io-format').forEach((b) => b.addEventListener('click', async () => {
      const format = b.dataset.format;
      m.setBusy(true);
      m.$('.io-progress').hidden = false;
      m.$('.io-status').textContent = `Preparing ${b.querySelector('b').textContent.trim()}…`;
      m.root.querySelectorAll('.io-format').forEach((x) => { x.disabled = true; });
      try {
        if (format === 'pdf') await printDeck(await deckOf(sync, token));
        else if (format === 'png') {
          const deck = await deckOf(sync, token);
          const id = slideId || sync?.state?.preview?.slideId || sync?.state?.program?.slideId || deck.slides[0]?.id;
          await exportSlidePng(deck, id);
        } else await downloadExport(token, format);
        toast('Export ready', 'ok');
      } catch (e) {
        toast(e.message || 'Export failed', 'error', 6000);
      } finally {
        m.setBusy(false);
        m.$('.io-progress').hidden = true;
        m.root.querySelectorAll('.io-format').forEach((x) => { x.disabled = false; });
      }
    }));
  });
}

// ---- PDF via print view -----------------------------------------------------------------
// A new window renders every visible slide with the shared renderer, one 1920×1080 page each,
// then opens the browser's print dialog ("Save as PDF").
export async function printDeck(deck) {
  const w = window.open('', '_blank');
  if (!w) throw new Error('Pop-up blocked: allow pop-ups to export a PDF.');
  const json = JSON.stringify(deck).replace(/</g, '\\u003c');
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(deck.title)}</title>
<base href="${esc(location.origin)}/">
<link rel="stylesheet" href="/assets/fonts/fonts.css">
<link rel="stylesheet" href="/public/css/render.css">
<style>
  @page { size: 1920px 1080px; margin: 0; }
  html, body { margin: 0; padding: 0; background: #000; }
  .page { width: 1920px; height: 1080px; position: relative; overflow: hidden; break-after: page; page-break-after: always; }
  .page:last-child { break-after: auto; page-break-after: auto; }
  #msg { position: fixed; top: 10px; left: 10px; z-index: 9; font: 16px system-ui; color: #fff; background: rgba(0,0,0,.7); padding: 8px 12px; border-radius: 8px; }
  @media print { #msg { display: none; } html, body { background: none; } }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body><div id="msg">Preparing slides for printing…</div>
<script type="application/json" id="deck">${json}</script>
<script type="module">
  const deck = JSON.parse(document.getElementById('deck').textContent);
  const steps = (s) => (s.elements || []).reduce((n, e) => n + (e.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);
  const msg = document.getElementById('msg');
  try {
    const R = await import('${RENDERER}');
    R.loadDeckFonts?.(deck);
    for (const slide of deck.slides.filter((s) => !s.hidden)) {
      const host = document.createElement('div');
      host.className = 'page';
      document.body.appendChild(host);
      const stage = R.createStage(host, { interactive: false, fit: 'contain' });
      R.applyDeckTheme?.(host, deck);
      stage.render(slide, deck, { step: steps(slide), animate: false });
    }
    document.querySelectorAll('video').forEach((v) => { v.pause?.(); v.removeAttribute('autoplay'); });
    await document.fonts?.ready;
    await Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 8000); }))));
    await new Promise((r) => setTimeout(r, 600));
    msg.remove();
    window.print();
  } catch (e) {
    msg.textContent = 'Could not load the slide renderer: ' + e.message;
  }
</script></body></html>`);
  w.document.close();
}

// ---- PNG of one slide (best effort) ---------------------------------------------------------
// Renders the slide off-screen, inlines images as data URLs and draws the DOM through an SVG
// foreignObject onto a canvas. Web fonts and cross-origin media may not survive; if the canvas
// is tainted the browser refuses toBlob and we tell the user to use PDF instead.
export async function exportSlidePng(deck, slideId) {
  const slide = deck.slides.find((s) => s.id === slideId) || deck.tempSlides?.find((s) => s.id === slideId) || deck.slides[0];
  if (!slide) throw new Error('No slide to export.');
  const R = await import(RENDERER);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1920px;height:1080px;overflow:hidden;pointer-events:none;';
  document.body.appendChild(host);
  try {
    const stage = R.createStage(host, { interactive: false, fit: 'contain' });
    R.applyDeckTheme?.(host, deck);
    stage.render(slide, deck, { step: stepsOf(slide), animate: false });
    await document.fonts?.ready;
    await new Promise((r) => setTimeout(r, 500));

    const clone = host.cloneNode(true);
    clone.style.cssText = 'position:relative;left:0;top:0;width:1920px;height:1080px;overflow:hidden;';
    // Copy CSS custom properties set inline on the host (deck theme vars).
    for (const p of host.style) if (p.startsWith('--')) clone.style.setProperty(p, host.style.getPropertyValue(p));
    const toData = async (url) => {
      const blob = await (await fetch(url, { credentials: 'same-origin' })).blob();
      return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    };
    const srcImgs = [...host.querySelectorAll('img')];
    const dstImgs = [...clone.querySelectorAll('img')];
    await Promise.all(dstImgs.map(async (im, i) => { try { im.src = await toData(srcImgs[i].currentSrc || srcImgs[i].src); } catch { im.remove(); } }));
    // Videos can't be serialised: swap in a still frame where possible.
    const srcVids = [...host.querySelectorAll('video')];
    [...clone.querySelectorAll('video')].forEach((v, i) => {
      const img = document.createElement('img');
      img.style.cssText = v.style.cssText; img.className = v.className;
      try { const c = document.createElement('canvas'); c.width = srcVids[i].videoWidth || 16; c.height = srcVids[i].videoHeight || 9; c.getContext('2d').drawImage(srcVids[i], 0, 0); img.src = c.toDataURL(); } catch { /* cross-origin */ }
      v.replaceWith(img);
    });
    let css = '';
    for (const sheet of document.styleSheets) { try { css += [...sheet.cssRules].map((r) => r.cssText).join('\n'); } catch { /* cross-origin sheet */ } }
    const xhtml = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:1920px;height:1080px"><style>${css.replace(/<\/style/gi, '')}</style>${xhtml}</div></foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    canvas.getContext('2d').drawImage(img, 0, 0);
    const blob = await new Promise((r, j) => { try { canvas.toBlob(r, 'image/png'); } catch (e) { j(e); } });
    if (!blob) throw new Error('This browser blocked the PNG export. Use PDF instead.');
    const n = deck.slides.indexOf(slide) + 1;
    saveBlob(blob, `${slug(deck.title)}-slide-${n || 1}.png`);
  } catch (e) {
    throw new Error(/tainted|insecure|security/i.test(e.message) ? 'This slide has media the browser will not let us capture. Use PDF instead.' : e.message);
  } finally {
    host.remove();
  }
}
