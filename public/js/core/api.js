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
