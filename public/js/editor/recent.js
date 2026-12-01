// "Recent decks" on this device (localStorage `ss_recent`), shown on the landing page (recent list and
// the "Continue presentation" card). Every screen that opens a deck records it here:
//   import { rememberRecent } from '/public/js/editor/recent.js';
//   rememberRecent({ token, title, role: 'editor' | 'presenter' });
// Entry: { token, title, editUrl, at (last opened, epoch ms), role }. Most recent first, max 20.
// No secrets: the edit key / PIN live in httpOnly cookies, never here.
export const RECENT_KEY = 'ss_recent';
export const RECENT_MAX = 20;

export function loadRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((d) => d && typeof d.token === 'string' && /^[a-z0-9]{6,32}$/.test(d.token)) : [];
  } catch { return []; }
}

export function saveRecent(list) {
  try {
    const clean = list.slice(0, RECENT_MAX).map((d) => ({
      token: d.token,
      title: String(d.title || 'Untitled presentation').slice(0, 200),
      editUrl: `/${encodeURIComponent(d.token)}/editor`,
      at: Number(d.at) || Date.now(),
      ...(d.role === 'presenter' || d.role === 'editor' ? { role: d.role } : {}),
    }));
    localStorage.setItem(RECENT_KEY, JSON.stringify(clean));
  } catch { /* private mode / quota */ }
}

// Move (or add) a deck to the top with a fresh "last opened" time. A presenter visit never downgrades
// an entry that was last opened in the editor to "presenter" if the title is unknown.
export function rememberRecent({ token, title, role = 'editor' } = {}) {
  if (!token) return;
  const list = loadRecent();
  const prev = list.find((d) => d.token === token);
  saveRecent([{ token, title: title || prev?.title || 'Untitled presentation', at: Date.now(), role }, ...list.filter((d) => d.token !== token)]);
}

export function forgetRecent(token) { saveRecent(loadRecent().filter((d) => d.token !== token)); }
