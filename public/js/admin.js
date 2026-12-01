// Admin page (screens/admin.html): sign in with ADMIN_KEY (httpOnly cookie), list / search / page
// through every presentation and user template, delete with a confirmation. API: routes/admin.js.
import { mountThemeSwitcher } from '/public/js/core/theme.js';
import { api, toast, esc } from '/public/js/core/api.js';
import { mountPager } from '/public/js/editor/pager.js';

const $ = (s) => document.querySelector(s);
mountThemeSwitcher($('#theme-switcher'));

let tab = 'decks';
let q = '';
const pager = mountPager($('#pager-host'), { sizeKey: 'ss_admin_page_size', defaultSize: 20, label: 'items', onChange: () => load() });

const fmtDate = (t) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);

function showLogin(msg = '') {
  $('#login').classList.remove('hidden');
  $('#panel').classList.add('hidden');
  $('#logout').classList.add('hidden');
  $('#stats').textContent = '';
  $('#login-msg').textContent = msg;
  setTimeout(() => $('#login-key').focus(), 30);
}
function showPanel() {
  $('#login').classList.add('hidden');
  $('#panel').classList.remove('hidden');
  $('#logout').classList.remove('hidden');
}

async function call(path, opts) {
  try { return await api(path, opts); } catch (e) {
    if (e.status === 401 || e.status === 403) { showLogin(e.status === 403 ? 'Session expired or wrong key.' : ''); throw e; }
    if (e.status === 429) { showLogin('Too many wrong keys from this address. Try again in a few minutes.'); throw e; }
    toast(e.message, 'error');
    throw e;
  }
}

async function refreshStats() {
  try {
    const r = await call('/api/admin/me');
    $('#stats').textContent = `${r.stats.decks} presentations · ${r.stats.publicTemplates}/${r.stats.templates} public templates`;
  } catch { /* handled */ }
}

const COLS = {
  decks: ['Title', 'Code', 'Slides', 'Size', 'Live', 'Created', 'Updated', ''],
  templates: ['Name', 'Category', 'Visibility', 'Slides', 'Author', 'From deck', 'Created', ''],
};

async function load() {
  const qs = new URLSearchParams({ page: String(pager.page), limit: String(pager.limit) });
  if (q) qs.set('q', q);
  if (tab === 'decks') qs.set('sort', $('#sort').value); else qs.set('visibility', $('#visibility').value);
  let r;
  try { r = await call(`/api/admin/${tab === 'decks' ? 'decks' : 'templates'}?${qs}`); } catch { return; }
  showPanel();
  // Deleting the last row of the last page: step back a page.
  if (!r.items.length && r.page > 1 && r.total) { pager.update({ page: r.pages, total: r.total }); return load(); }
  pager.update({ page: r.page, limit: r.limit, total: r.total });
  $('#table thead').innerHTML = `<tr>${COLS[tab].map((c) => `<th>${esc(c)}</th>`).join('')}</tr>`;
  const body = $('#table tbody');
  body.innerHTML = '';
  $('#empty').classList.toggle('hidden', r.items.length > 0);
  for (const it of r.items) body.append(tab === 'decks' ? deckRow(it) : templateRow(it));
}

function delBtn(label, onConfirm) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn danger'; b.textContent = 'Delete';
  b.addEventListener('click', async () => {
    if (!(await confirmBox(label))) return;
    b.disabled = true;
    try { await onConfirm(); toast('Deleted', 'ok'); load(); refreshStats(); } catch { b.disabled = false; }
  });
  return b;
}

function deckRow(d) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td class="title"><a href="/${encodeURIComponent(d.token)}/live" target="_blank" rel="noopener" title="Open the live output">${esc(d.title)}</a></td>
    <td><code>${esc(d.token)}</code></td><td>${d.slides}${d.tempSlides ? ` <small class="muted">+${d.tempSlides} temp</small>` : ''}</td>
    <td>${fmtSize(d.size)}</td><td>${d.viewers ? `<span class="badge live">${d.viewers}</span>` : '<span class="muted">0</span>'}</td>
    <td>${esc(fmtDate(d.createdAt))}</td><td>${esc(fmtDate(d.updatedAt))}</td><td class="act"></td>`;
  tr.querySelector('.act').append(delBtn(`Delete “${d.title}” (${d.token})? Its slides, media, live state and stats are removed for good${d.viewers ? `, and the ${d.viewers} open screen${d.viewers === 1 ? '' : 's'} will be disconnected` : ''}. This cannot be undone.`,
    () => call(`/api/admin/decks/${encodeURIComponent(d.token)}`, { method: 'DELETE' })));
  return tr;
}

function templateRow(t) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td class="title"><a href="/?template=${encodeURIComponent(t.id)}" target="_blank" rel="noopener" title="Open the template link">${esc(t.name)}</a>${t.description ? `<small class="muted">${esc(t.description)}</small>` : ''}</td>
    <td>${esc(t.category)}</td><td>${t.isPublic ? '<span class="badge preview">public</span>' : '<span class="muted">private link</span>'}</td>
    <td>${t.slides}</td><td>${esc(t.author || '—')}</td><td><code>${esc(t.ownerToken)}</code></td><td>${esc(fmtDate(t.createdAt))}</td><td class="act"></td>`;
  tr.querySelector('.act').append(delBtn(`Delete the template “${t.name}”? People who use its link will get “not found”. Decks made from it are not affected. This cannot be undone.`,
    () => call(`/api/admin/templates/${encodeURIComponent(t.id)}`, { method: 'DELETE' })));
  return tr;
}

// Small confirm dialog (theme.css modal styles).
function confirmBox(text) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h2>Delete?</h2></div><div class="modal-body"><p></p>
      <div class="row modal-actions"><div class="grow"></div><button class="btn" type="button" data-a="no">Cancel</button><button class="btn danger" type="button" data-a="yes">Delete</button></div></div></div>`;
    back.querySelector('p').textContent = text;
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    back.addEventListener('click', (e) => { if (e.target === back) done(false); const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a === 'yes'); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    back.querySelector('[data-a="no"]').focus();
  });
}

// ---- events ----
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-msg').textContent = '';
  try {
    await api('/api/admin/login', { method: 'POST', body: { key: $('#login-key').value } });
    $('#login-key').value = '';
    showPanel();
    refreshStats();
    load();
  } catch (err) {
    $('#login-msg').textContent = err.status === 429 ? 'Too many wrong keys from this address. Try again in a few minutes.' : 'Wrong admin key.';
  }
});
$('#logout').addEventListener('click', async () => { try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* ignore */ } showLogin(); });
document.querySelectorAll('.tabs .tab').forEach((b) => b.addEventListener('click', () => {
  tab = b.dataset.tab;
  document.querySelectorAll('.tabs .tab').forEach((x) => x.classList.toggle('on', x === b));
  $('#sort').classList.toggle('hidden', tab !== 'decks');
  $('#visibility').classList.toggle('hidden', tab === 'decks');
  $('#q').placeholder = tab === 'decks' ? 'Search title or code…' : 'Search name, author or deck code…';
  pager.reset();
  load();
}));
let qt = null;
$('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { q = $('#q').value.trim(); pager.reset(); load(); }, 250); });
$('#sort').addEventListener('change', () => { pager.reset(); load(); });
$('#visibility').addEventListener('change', () => { pager.reset(); load(); });
$('#refresh').addEventListener('click', () => { load(); refreshStats(); });

// Start: try the cookie session; the 401 handler shows the sign-in form.
(async () => {
  try { await api('/api/admin/me'); showPanel(); refreshStats(); load(); } catch (e) { showLogin(e.status === 429 ? 'Too many wrong keys from this address. Try again in a few minutes.' : ''); }
})();
