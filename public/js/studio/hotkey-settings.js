// Studio → Hotkeys tab: rebind every action in ACTIONS by capturing the next key or mouse button.
// Bindings are per browser (localStorage) and shared by editor, presenter, view and live.
import { ACTIONS, loadBindings, saveBindings, resetBindings, prettyCode } from '../core/hotkeys.js';
import { toast, esc } from '../core/api.js';

export const capture = { active: false };

export function mountHotkeySettings(el) {
  let draft = loadBindings();
  let dirty = false;

  function paint() {
    el.innerHTML = `<p class="muted" style="margin:0 0 10px">Click <b>+</b>, then press a key or click a mouse button to add a binding. Presentation clickers usually send PageUp / PageDown.</p>
      <div class="st-keys">${Object.entries(ACTIONS).map(([a, label]) => `<div class="st-key-row"><span class="lbl">${esc(label)}</span>
        <span class="chips">${(draft[a] || []).map((c) => `<span class="chip"><kbd>${esc(prettyCode(c))}</kbd><button class="x" data-del="${a}" data-code="${esc(c)}" title="Remove">×</button></span>`).join('')}
        <button class="btn icon" data-add="${a}" title="Add binding">+</button></span></div>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" data-act="save" ${dirty ? '' : 'disabled'}>Save</button>
      <button class="btn" data-act="reset">Reset to defaults</button><span class="muted">${dirty ? 'Unsaved changes' : ''}</span></div>`;
  }

  function startCapture(action, btn) {
    capture.active = true;
    btn.textContent = 'Press…';
    btn.classList.add('on');
    const done = (code) => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
      window.removeEventListener('contextmenu', noMenu, true);
      setTimeout(() => { capture.active = false; }, 0);
      if (code) {
        for (const k of Object.keys(draft)) draft[k] = (draft[k] || []).filter((c) => c !== code); // one action per input
        draft[action] = [...(draft[action] || []), code];
        dirty = true;
      }
      paint();
    };
    const onKey = (e) => { e.preventDefault(); e.stopPropagation(); done(e.code === 'Escape' ? null : e.code); };
    const onMouse = (e) => { if (e.target === btn) return; e.preventDefault(); e.stopPropagation(); done(`Mouse${e.button}`); };
    const noMenu = (e) => e.preventDefault();
    setTimeout(() => {
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousedown', onMouse, true);
      window.addEventListener('contextmenu', noMenu, true);
    }, 0);
  }

  el.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return startCapture(add.dataset.add, add);
    const del = e.target.closest('[data-del]');
    if (del) { draft[del.dataset.del] = draft[del.dataset.del].filter((c) => c !== del.dataset.code); dirty = true; return paint(); }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'save') { saveBindings(draft); dirty = false; paint(); toast('Hotkeys saved', 'ok'); }
    if (act === 'reset') { draft = resetBindings(); dirty = false; paint(); toast('Hotkeys reset to defaults', 'ok'); }
  });
  paint();
}
