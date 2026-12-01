// Studio → Hotkeys tab: rebind every action in ACTIONS by capturing the next key or mouse button,
// plus a "Touch" section (gestures on phones / tablets and the floating touch bar on /live).
// Bindings are per browser (localStorage 'ss_hotkeys' and 'ss_touch') and shared by editor,
// presenter, view and live. mountTouchSettings() is reused by the presenter console's touch modal.
import {
  ACTIONS, loadBindings, saveBindings, resetBindings, prettyCode,
  GESTURES, TOUCH_ACTIONS, loadTouch, saveTouch, resetTouch,
} from '../core/hotkeys.js';
import { toast, esc } from '../core/api.js';

export const capture = { active: false };

const BAR_OPTS = { auto: 'Auto (touch screens only)', on: 'Always', off: 'Never' };

// Rows for the touch gestures: an on/off checkbox and an action picker per gesture.
function touchRowsHtml(t) {
  return `<div class="st-keys tc-rows">${Object.entries(GESTURES).map(([g, label]) => {
    const s = t.gestures[g];
    return `<div class="st-key-row tc-row"><label class="lbl tc-lbl"><input type="checkbox" data-tg-on="${g}" ${s.on ? 'checked' : ''}> ${esc(label)}</label>
      <span class="chips"><select data-tg-act="${g}" aria-label="${esc(label)} action" ${s.on ? '' : 'disabled'}>${Object.entries(TOUCH_ACTIONS).map(([a, l]) => `<option value="${a}"${a === s.action ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></span></div>`;
  }).join('')}
  <div class="st-key-row tc-row"><span class="lbl">Touch control bar on /live</span>
    <span class="chips"><select data-tg-bar aria-label="Touch control bar">${Object.entries(BAR_OPTS).map(([v, l]) => `<option value="${v}"${v === t.bar ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></span></div></div>`;
}

function readTouchRows(el, t) {
  el.querySelectorAll('[data-tg-on]').forEach((c) => { t.gestures[c.dataset.tgOn].on = c.checked; });
  el.querySelectorAll('[data-tg-act]').forEach((s) => { t.gestures[s.dataset.tgAct].action = s.value; });
  const bar = el.querySelector('[data-tg-bar]');
  if (bar) t.bar = bar.value;
  return t;
}

const TOUCH_HELP = '<p class="muted tc-help">Gestures work on the slide area of the presenter console, and on /live and /view when that screen may navigate. Swipes need about 50 px; a long press is 0.6 s. Tap zones (left / right third) are off by default.</p>';

// Stand-alone touch settings (saves on every change). Used by the presenter console.
export function mountTouchSettings(el) {
  let t = loadTouch();
  const paint = () => {
    el.innerHTML = `${TOUCH_HELP}${touchRowsHtml(t)}<div class="row" style="margin-top:12px"><button class="btn" type="button" data-tg-reset>Reset to defaults</button></div>`;
  };
  el.addEventListener('change', () => { t = readTouchRows(el, t); saveTouch(t); window.dispatchEvent(new StorageEvent('storage', { key: 'ss_touch' })); paint(); });
  el.addEventListener('click', (e) => {
    if (!e.target.closest('[data-tg-reset]')) return;
    t = resetTouch(); window.dispatchEvent(new StorageEvent('storage', { key: 'ss_touch' })); paint(); toast('Touch gestures reset', 'ok', 1500);
  });
  paint();
}

export function mountHotkeySettings(el) {
  let draft = loadBindings();
  let touch = loadTouch();
  let dirty = false;

  function paint() {
    el.innerHTML = `<p class="muted" style="margin:0 0 10px">Click <b>+</b>, then press a key or click a mouse button to add a binding. Presentation clickers usually send PageUp / PageDown.</p>
      <div class="st-keys">${Object.entries(ACTIONS).map(([a, label]) => `<div class="st-key-row"><span class="lbl">${esc(label)}</span>
        <span class="chips">${(draft[a] || []).map((c) => `<span class="chip"><kbd>${esc(prettyCode(c))}</kbd><button class="x" data-del="${a}" data-code="${esc(c)}" title="Remove">×</button></span>`).join('')}
        <button class="btn icon" data-add="${a}" title="Add binding">+</button></span></div>`).join('')}</div>
      <h3 class="tc-title" style="margin:18px 0 6px;font-size:14px">Touch</h3>${TOUCH_HELP}${touchRowsHtml(touch)}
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

  el.addEventListener('change', (e) => {
    if (!e.target.closest('[data-tg-on], [data-tg-act], [data-tg-bar]')) return;
    touch = readTouchRows(el, touch); dirty = true; paint();
  });
  el.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return startCapture(add.dataset.add, add);
    const del = e.target.closest('[data-del]');
    if (del) { draft[del.dataset.del] = draft[del.dataset.del].filter((c) => c !== del.dataset.code); dirty = true; return paint(); }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'save') { saveBindings(draft); saveTouch(touch); dirty = false; paint(); toast('Hotkeys saved', 'ok'); }
    if (act === 'reset') { draft = resetBindings(); touch = resetTouch(); dirty = false; paint(); toast('Hotkeys reset to defaults', 'ok'); }
  });
  paint();
}
