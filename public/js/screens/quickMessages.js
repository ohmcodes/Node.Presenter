// Editable quick-message chips, shared by the studio (crew → presenter) and the presenter console
// (presenter → crew). The list is saved per deck in localStorage; defaults come back with "Reset".
//   const q = mountQuickList(host, { storageKey, defaults, onPick: (text) => send(text) });
//   q.refresh(); q.list();
import { esc } from '../core/api.js';

const MAX_ITEMS = 24;
const MAX_LEN = 80;

function load(key, defaults) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(v)) return v.map((x) => String(x).slice(0, MAX_LEN)).filter(Boolean).slice(0, MAX_ITEMS);
  } catch { /* fall through */ }
  return [...defaults];
}
function save(key, list) { try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* ignore */ } }

export function mountQuickList(host, { storageKey, defaults = [], onPick, label = 'Quick messages' }) {
  let items = load(storageKey, defaults);
  let editing = false;
  host.classList.add('qm');

  function draw() {
    if (!editing) {
      host.innerHTML = `${items.map((t, i) => `<button type="button" class="btn qm-chip" data-qm-pick="${i}">${esc(t)}</button>`).join('')}
        <button type="button" class="btn ghost icon qm-edit" data-qm-act="edit" title="Edit ${esc(label.toLowerCase())}">✎</button>`;
      return;
    }
    host.innerHTML = `<div class="qm-editor">
      ${items.map((t, i) => `<div class="row"><input data-qm-item="${i}" maxlength="${MAX_LEN}" value="${esc(t)}" class="grow"><button type="button" class="btn ghost icon" data-qm-del="${i}" title="Remove">✕</button></div>`).join('')}
      <div class="row"><input data-qm-new maxlength="${MAX_LEN}" placeholder="New quick message" class="grow"><button type="button" class="btn" data-qm-act="add">Add</button></div>
      <div class="row"><button type="button" class="btn primary" data-qm-act="done">Done</button><button type="button" class="btn ghost" data-qm-act="reset">Reset to defaults</button></div>
    </div>`;
  }

  const collect = () => {
    host.querySelectorAll('[data-qm-item]').forEach((inp) => { items[Number(inp.dataset.qmItem)] = inp.value.trim(); });
    items = items.filter(Boolean);
  };
  const add = () => {
    const inp = host.querySelector('[data-qm-new]');
    const v = inp?.value.trim();
    collect();
    if (v && items.length < MAX_ITEMS) items.push(v);
    save(storageKey, items); draw();
    host.querySelector('[data-qm-new]')?.focus();
  };

  host.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !host.contains(b)) return;
    e.stopPropagation();
    const d = b.dataset;
    if (d.qmPick != null) return onPick?.(items[Number(d.qmPick)]);
    if (d.qmDel != null) { collect(); items.splice(Number(d.qmDel), 1); save(storageKey, items); return draw(); }
    switch (d.qmAct) {
      case 'edit': editing = true; return draw();
      case 'add': return add();
      case 'done': collect(); save(storageKey, items); editing = false; return draw();
      case 'reset': items = [...defaults]; save(storageKey, items); return draw();
      default:
    }
  });
  host.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-qm-new]')) { e.preventDefault(); add(); }
    e.stopPropagation(); // typing here must not trigger screen hotkeys
  });
  draw();
  return { refresh: draw, list: () => [...items] };
}
