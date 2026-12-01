// Tiny REST helper. Cookies carry the edit key / PIN, so most calls need no headers.
import { tokenFromPath } from './sync.js';

export async function api(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...authHeaders(), ...headers },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  if (raw) return res;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw Object.assign(new Error(data?.error || res.statusText), { status: res.status, data });
  return data;
}

function authHeaders() {
  const t = tokenFromPath();
  const h = {};
  try {
    const k = sessionStorage.getItem(`ss_key_${t}`); if (k) h['x-edit-key'] = k;
    const p = sessionStorage.getItem(`ss_pin_${t}`); if (p) h['x-pin'] = p;
  } catch { /* ignore */ }
  return h;
}

export const deckUrl = (token = tokenFromPath()) => `/api/decks/${token}`;

// Toast notifications used across screens.
export function toast(msg, type = 'info', ms = 3000) {
  let host = document.getElementById('toasts');
  if (!host) { host = document.createElement('div'); host.id = 'toasts'; document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => Math.random().toString(36).slice(2, 14);

// Copy text to the clipboard (falls back to execCommand on insecure origins). Shows a toast.
export async function copyText(text, { ok = 'Copied' } = {}) {
  try { await navigator.clipboard.writeText(text); toast(ok, 'ok', 1500); return true; } catch { /* fallback */ }
  const t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select();
  let done = false;
  try { done = document.execCommand('copy'); } catch { /* ignore */ }
  t.remove();
  toast(done ? ok : 'Copy failed: select the text and copy it manually', done ? 'ok' : 'error', done ? 1500 : 3000);
  return done;
}

// Parse a deck code or any StageSync link ("https://host/abc123/live?x", "abc123") → token or ''.
export function parseDeckToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/(?:^|\/)([a-z0-9]{6,32})\/(?:editor|presenter|live|view)(?:[/?#]|$)/i);
  if (m) return m[1].toLowerCase();
  const last = s.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() || '';
  return /^[a-z0-9]{6,32}$/i.test(last) ? last.toLowerCase() : '';
}
