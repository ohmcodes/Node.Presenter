// "Save as template" (File menu / gallery): saves the deck as stored on the server as a user template,
// public (community gallery) or private-link, and lists / deletes the templates saved from this deck.
// REST: POST|GET /api/decks/:token/templates, DELETE /api/templates/user/:id (docs/API.md).
import { api, toast, copyText } from '../core/api.js';
import { store } from './state.js';
import { persist } from './persist.js';
import { h, modal, confirmModal } from './ui.js';

const CATEGORIES = ['Business', 'Education', 'Events', 'Marketing', 'Tech', 'Personal', 'Creative', 'Worship', 'Other'];
const linkFor = (id) => `${location.origin}/?template=${encodeURIComponent(id)}`;

function shareButtons(url, name) {
  const row = h('div.row', {}, h('button.btn', { text: '⧉ Copy link', on: { click: () => copyText(url, { ok: 'Template link copied' }) } }));
  if (navigator.share) row.append(h('button.btn', { text: '↗ Share…', on: { click: () => navigator.share({ title: `${name} · StageSync template`, url }).catch(() => {}) } }));
  return row;
}

export function openSaveTemplate() {
  const token = store.sync?.token;
  if (!token || !store.deck) return;
  const m = modal('Save as template');
  const name = h('input', { value: store.deck.title || 'My template', maxlength: 80, required: true });
  const category = h('select', {}, ...CATEGORIES.map((c) => h('option', { value: c, text: c })));
  const description = h('textarea', { rows: 2, maxlength: 300, placeholder: 'What is it for? (optional)' });
  const author = h('input', { maxlength: 60, placeholder: 'Your name (optional)', value: (() => { try { return localStorage.getItem('ss_name') || ''; } catch { return ''; } })() });
  const vis = (v, label, hint, checked) => h('label.radio-card', {}, h('input', { type: 'radio', name: 'tpl-vis', value: v, checked }), h('span', {}, h('b', { text: label }), h('small.muted', { text: hint })));
  const pubRadio = vis('public', 'Public', 'Listed in the community gallery on the home page.', false);
  const privRadio = vis('private', 'Private link', 'Only people with the link can use it.', true);
  const save = h('button.btn.primary', { text: 'Save template' });
  const result = h('div.tpl-result');
  const mine = h('div.tpl-mine');
  for (const el of [name, description, author]) el.style.width = '100%';
  m.body.append(
    h('p.muted', { text: 'Saves a copy of this deck (slides, temp slides, notes and theme). Uploaded media stays linked to this deck.' }),
    h('div.form-grid', {},
      h('label.field', {}, 'Name', name),
      h('label.field', {}, 'Category', category),
      h('label.field.wide', {}, 'Description', description),
      h('label.field', {}, 'Author', author)),
    h('div.radio-row', {}, privRadio, pubRadio),
    h('div.row.modal-actions', {}, h('div.grow'), h('button.btn', { text: 'Close', on: { click: () => m.close() } }), save),
    result,
    h('div.panel-title', { text: 'Templates saved from this deck' }),
    mine);

  save.onclick = async () => {
    if (!name.value.trim()) { name.focus(); return; }
    save.disabled = true;
    try {
      // The server saves its stored copy: push pending edits first.
      await persist.flushAndWait?.();
      const isPublic = m.body.querySelector('input[name=tpl-vis]:checked')?.value === 'public';
      const t = await api(`/api/decks/${encodeURIComponent(token)}/templates`, { method: 'POST', body: { name: name.value, category: category.value, description: description.value, author: author.value, public: isPublic } });
      const url = linkFor(t.id);
      const keyInput = h('input', { value: t.deleteKey, readOnly: true });
      const urlInput = h('input', { value: url, readOnly: true });
      keyInput.style.width = urlInput.style.width = '100%';
      result.replaceChildren(h('div.glass.tpl-saved', {},
        h('b', { text: `Saved “${t.name}” (${t.isPublic ? 'public' : 'private link'})` }),
        h('label.field', {}, 'Share link (opens the home page with this template selected)', urlInput),
        shareButtons(url, t.name),
        h('label.field', {}, 'Delete key: keep it to delete the template later without this deck', keyInput),
        h('div.row', {}, h('button.btn.tiny', { text: '⧉ Copy delete key', on: { click: () => copyText(t.deleteKey, { ok: 'Delete key copied' }) } }))));
      toast('Template saved', 'ok');
      loadMine();
    } catch (e) { toast(`Could not save: ${e.message}`, 'error', 5000); }
    save.disabled = false;
  };

  async function loadMine() {
    try {
      const r = await api(`/api/decks/${encodeURIComponent(token)}/templates`);
      mine.replaceChildren();
      if (!r.items.length) { mine.append(h('p.muted', { text: 'None yet.' })); return; }
      for (const t of r.items) {
        const url = linkFor(t.id);
        mine.append(h('div.tpl-mine-row', {},
          h('span.badge', { text: t.isPublic ? 'public' : 'private' }),
          h('span.grow', { text: `${t.name} · ${t.category} · ${t.slides} slides` }),
          h('button.btn.tiny', { text: '⧉ Link', title: url, on: { click: () => copyText(url, { ok: 'Template link copied' }) } }),
          h('button.btn.tiny.danger', { text: 'Delete', on: { click: async () => {
            if (!(await confirmModal('Delete template?', `“${t.name}” will be removed for everyone. Decks already made from it are not affected. This cannot be undone.`))) return;
            try { await api(`/api/templates/user/${encodeURIComponent(t.id)}`, { method: 'DELETE' }); toast('Template deleted', 'ok'); loadMine(); } catch (e) { toast(e.message, 'error'); }
          } } })));
      }
    } catch (e) { mine.replaceChildren(h('p.muted', { text: `Could not load: ${e.message}` })); }
  }
  loadMine();
  setTimeout(() => name.select(), 30);
}
