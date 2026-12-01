// Help / tutorial page: theme switcher, quick-start stepper, "open a deck" box and the live hotkey table.
import { mountThemeSwitcher } from './core/theme.js';
import { ACTIONS, loadBindings, prettyCode } from './core/hotkeys.js';

mountThemeSwitcher(document.getElementById('theme-switcher'));

// ---- Quick start stepper -------------------------------------------------------------------------
const stepper = document.getElementById('stepper');
const panels = [...stepper.querySelectorAll('.step')];
const tabs = [...stepper.querySelectorAll('[data-go]')];
const dots = [...document.querySelectorAll('#step-dots span')];
const back = document.getElementById('step-back');
const next = document.getElementById('step-next');
let current = 0;

function show(i, focus = false) {
  current = Math.max(0, Math.min(panels.length - 1, i));
  panels.forEach((p, n) => { p.hidden = n !== current; });
  tabs.forEach((t, n) => {
    t.setAttribute('aria-selected', String(n === current));
    t.classList.toggle('done', n < current);
    t.tabIndex = n === current ? 0 : -1;
  });
  dots.forEach((d, n) => d.classList.toggle('on', n === current));
  back.disabled = current === 0;
  next.textContent = current === panels.length - 1 ? 'Start again ↺' : 'Next →';
  if (focus) tabs[current].focus();
}

tabs.forEach((t) => t.addEventListener('click', () => show(Number(t.dataset.go))));
back.addEventListener('click', () => show(current - 1));
next.addEventListener('click', () => show(current === panels.length - 1 ? 0 : current + 1));
stepper.querySelector('.step-tabs').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') { e.preventDefault(); show(current + 1, true); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1, true); }
});
show(0);

// ---- Open a deck ---------------------------------------------------------------------------------
const TOKEN_RE = /^[a-z0-9]{6,32}$/; // same rule as functions/tokens.js isValidToken
const SCREENS = ['editor', 'presenter', 'view', 'live'];

// Accepts a bare code, "/code/live", "host/code/editor?k=…" or a full URL. Returns { code, k, pin }.
export function parseDeckInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (TOKEN_RE.test(s.toLowerCase())) return { code: s.toLowerCase(), k: '', pin: '' };
  let url;
  try { url = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://x/${s.replace(/^\/+/, '')}`); } catch { return null; }
  const parts = url.pathname.split('/').filter(Boolean);
  const idx = parts.findIndex((p) => SCREENS.includes(p.toLowerCase()));
  const candidate = idx > 0 ? parts[idx - 1] : parts[parts.length - 1];
  if (!candidate || !TOKEN_RE.test(candidate.toLowerCase())) return null;
  return { code: candidate.toLowerCase(), k: url.searchParams.get('k') || '', pin: url.searchParams.get('pin') || '' };
}

const form = document.getElementById('open-form');
const input = document.getElementById('open-code');
const msg = document.getElementById('open-msg');
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const screen = e.submitter?.dataset.screen || 'live';
  const parsed = parseDeckInput(input.value);
  if (!parsed) {
    msg.textContent = 'That does not look like a deck code. Codes are 6 to 32 lowercase letters and digits, for example k7m2qx9a3p.';
    msg.classList.add('err');
    input.focus();
    return;
  }
  msg.classList.remove('err');
  // Carry a pasted key/PIN only to the screen that uses it (the server moves it into a cookie).
  const q = screen === 'editor' && parsed.k ? `?k=${encodeURIComponent(parsed.k)}`
    : screen === 'presenter' && parsed.pin ? `?pin=${encodeURIComponent(parsed.pin)}` : '';
  location.href = `/${parsed.code}/${screen}${q}`;
});

// ---- Hotkeys table (reads this browser's bindings) -----------------------------------------------
const tbody = document.querySelector('#keys-show tbody');
const bindings = loadBindings();
tbody.replaceChildren(...Object.entries(ACTIONS).map(([action, label]) => {
  const tr = document.createElement('tr');
  const name = document.createElement('td');
  name.textContent = label;
  const keys = document.createElement('td');
  const codes = bindings[action] || [];
  if (!codes.length) keys.textContent = '—';
  codes.forEach((c, i) => {
    if (i) keys.append(' ');
    const k = document.createElement('kbd');
    k.textContent = prettyCode(c);
    keys.append(k);
  });
  tr.append(name, keys);
  return tr;
}));
