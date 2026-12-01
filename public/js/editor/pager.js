// Pagination bar shared by the landing gallery, the editor's template gallery and the admin page.
//   const pager = mountPager(host, { sizeKey: 'ss_tpl_page_size', onChange: ({ page, limit }) => … });
//   pager.update({ page, limit, total });   // redraws "Showing x–y of N", page buttons, size select
// The page size (10/20/30/50/100) is remembered in localStorage under sizeKey. Plain DOM, no imports,
// so pages without the editor's UI helpers can use it.
export const PAGE_SIZES = [10, 20, 30, 50, 100];

export function loadPageSize(key, fallback = 20) {
  try { const v = Number(localStorage.getItem(key)); return PAGE_SIZES.includes(v) ? v : fallback; } catch { return fallback; }
}
function savePageSize(key, v) { try { localStorage.setItem(key, String(v)); } catch { /* private mode */ } }

// Page numbers to show: first, last, current ±1, with gaps as null → "…".
export function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  if (page <= 3) [2, 3, 4].forEach((p) => set.add(p));
  if (page >= pages - 2) [pages - 1, pages - 2, pages - 3].forEach((p) => set.add(p));
  const sorted = [...set].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => { if (i && p - sorted[i - 1] > 1) out.push(null); out.push(p); });
  return out;
}

export function mountPager(host, { sizeKey, defaultSize = 20, onChange, label = 'items' } = {}) {
  let state = { page: 1, limit: loadPageSize(sizeKey, defaultSize), total: 0 };
  const el = document.createElement('div');
  el.className = 'pager';
  el.setAttribute('role', 'navigation');
  el.setAttribute('aria-label', 'Pagination');
  const info = document.createElement('span');
  info.className = 'pager-info muted';
  const nums = document.createElement('div');
  nums.className = 'pager-nums';
  const size = document.createElement('select');
  size.className = 'pager-size';
  size.setAttribute('aria-label', 'Items per page');
  for (const n of PAGE_SIZES) { const o = document.createElement('option'); o.value = String(n); o.textContent = `${n} / page`; size.append(o); }
  size.value = String(state.limit);
  size.addEventListener('change', () => {
    state.limit = Number(size.value);
    savePageSize(sizeKey, state.limit);
    state.page = 1;
    onChange?.({ page: 1, limit: state.limit });
  });
  el.append(info, nums, size);
  host.append(el);

  const pages = () => Math.max(1, Math.ceil(state.total / state.limit));
  const go = (p) => {
    const n = Math.min(pages(), Math.max(1, p));
    if (n === state.page) return;
    state.page = n;
    onChange?.({ page: n, limit: state.limit });
  };
  const btn = (text, title, page, { on = false, disabled = false } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn pager-btn${on ? ' on' : ''}`;
    b.textContent = text;
    b.title = title;
    b.disabled = disabled;
    if (on) b.setAttribute('aria-current', 'page');
    b.addEventListener('click', () => go(page));
    return b;
  };

  function draw() {
    const n = pages();
    const from = state.total ? (state.page - 1) * state.limit + 1 : 0;
    const to = Math.min(state.total, state.page * state.limit);
    info.textContent = state.total ? `Showing ${from}–${to} of ${state.total} ${label}` : `No ${label}`;
    nums.replaceChildren(btn('‹', 'Previous page', state.page - 1, { disabled: state.page <= 1 }));
    for (const p of pageList(state.page, n)) {
      if (p == null) { const s = document.createElement('span'); s.className = 'pager-gap muted'; s.textContent = '…'; nums.append(s); } else nums.append(btn(String(p), `Page ${p}`, p, { on: p === state.page }));
    }
    nums.append(btn('›', 'Next page', state.page + 1, { disabled: state.page >= n }));
    nums.classList.toggle('hidden', n <= 1);
    size.value = String(state.limit);
  }

  draw();
  return {
    el,
    get page() { return state.page; },
    get limit() { return state.limit; },
    // Partial update; clamps the page to the available range and redraws.
    update(patch = {}) {
      state = { ...state, ...patch };
      const n = pages();
      if (state.page > n) state.page = n;
      draw();
      return state;
    },
    reset() { state.page = 1; draw(); },
  };
}

// Client-side paging helper: slice an array for the pager's current page.
export function pageSlice(list, page, limit) {
  const start = (page - 1) * limit;
  return list.slice(start, start + limit);
}

// Server-paged list mixed into a client-side pager (e.g. built-in templates first, then community
// templates). Loads the server pages (of `pageSize`) that cover the requested index range and caches
// them for the current `key` (filters); a new key starts over.
//   const remote = remoteList({ fetchPage: (page, limit, key) => api(...) /* → { items, total } */ });
//   await remote.ensure(key, from, to); remote.total; remote.item(i)
export function remoteList({ fetchPage, pageSize = 100 }) {
  let st = null;
  const reset = (key) => { st = { key, total: 0, known: false, items: [], loaded: new Set(), pending: new Map() }; };
  reset('');
  return {
    get total() { return st.total; },
    get known() { return st.known; },
    item(i) { return st.items[i] || null; },
    async ensure(key, from, to) {
      if (st.key !== key) reset(key);
      const cur = st;
      const pages = new Set([Math.floor(Math.max(0, from) / pageSize) + 1]);
      for (let i = Math.max(0, from); i < to; i += pageSize) pages.add(Math.floor(i / pageSize) + 1);
      if (to > from) pages.add(Math.floor((to - 1) / pageSize) + 1);
      await Promise.all([...pages].map((p) => {
        if (cur.loaded.has(p) || (cur.known && (p - 1) * pageSize >= cur.total)) return null;
        if (!cur.pending.has(p)) {
          cur.pending.set(p, Promise.resolve(fetchPage(p, pageSize, key)).then((r) => {
            cur.total = Number(r?.total) || 0; cur.known = true;
            (r?.items || []).forEach((t, i) => { cur.items[(p - 1) * pageSize + i] = t; });
            cur.loaded.add(p);
          }).catch(() => { cur.known = true; }).finally(() => cur.pending.delete(p)));
        }
        return cur.pending.get(p);
      }));
      return st === cur;
    },
  };
}
