// Editor Share dialog: the deck's public links (live, view, presenter) with QR codes, copy, the native
// Web Share API and share intents (WhatsApp, Telegram, Messenger, X, Facebook, LinkedIn, Email, SMS).
// Data: GET /api/decks/:token/share-kit?pin=0|1 (crew). The editor link (edit key) is never shown or
// shared here; the presenter link carries the PIN only when "include PIN" is ticked.
import { api, copyText } from '../core/api.js';
import { h, modal } from './ui.js';

const LINKS = [
  { k: 'live', title: 'Live output', hint: 'Projector / TV. Public, read-only.' },
  { k: 'view', title: 'Crew monitor', hint: 'Follows the studio preview. Public, read-only.' },
  { k: 'presenter', title: 'Presenter console', hint: 'Needs the PIN to control the show.' },
];

// Intent URLs only: no external scripts or SDKs. Each opens in a new tab.
const enc = encodeURIComponent;
export const SHARE_TARGETS = [
  { id: 'whatsapp', label: 'WhatsApp', url: (u, t) => `https://wa.me/?text=${enc(`${t} ${u}`)}` },
  { id: 'telegram', label: 'Telegram', url: (u, t) => `https://t.me/share/url?url=${enc(u)}&text=${enc(t)}` },
  // Messenger has no app-less web intent: mobile opens the app; desktop copies the link and opens messenger.com.
  { id: 'messenger', label: 'Messenger', url: () => 'https://www.messenger.com/', mobile: (u) => `fb-messenger://share/?link=${enc(u)}`, copyFirst: true },
  { id: 'x', label: 'X', url: (u, t) => `https://twitter.com/intent/tweet?url=${enc(u)}&text=${enc(t)}` },
  { id: 'facebook', label: 'Facebook', url: (u) => `https://www.facebook.com/sharer/sharer.php?u=${enc(u)}` },
  { id: 'linkedin', label: 'LinkedIn', url: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${enc(u)}` },
  { id: 'email', label: 'Email', url: (u, t) => `mailto:?subject=${enc(t)}&body=${enc(`${t}\n${u}`)}` },
  { id: 'sms', label: 'SMS', url: (u, t) => `sms:?&body=${enc(`${t} ${u}`)}` },
];
const ICON = { whatsapp: '🟢', telegram: '✈', messenger: '💬', x: '𝕏', facebook: 'f', linkedin: 'in', email: '✉', sms: '💬' };
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export async function openEditorShare(sync) {
  const m = modal('Share', { wide: true });
  const pinToggle = h('input', { type: 'checkbox' });
  const pinBox = h('div.share-pin');
  const grid = h('div.share-grid');
  m.body.append(pinBox, grid,
    h('label.toggle.share-pin-toggle', {}, pinToggle, h('span', { text: 'Include the PIN in the presenter link (anyone with that link can control the show)' })),
    h('p.share-warn.muted', { html: '🔒 The <b>editor link</b> holds the edit key and gives full control. It is never shown or shared here.' }));

  async function load() {
    grid.replaceChildren(h('p.muted', { text: 'Loading…' }));
    let data;
    try { data = await api(`/api/decks/${encodeURIComponent(sync.token)}/share-kit${pinToggle.checked ? '?pin=1' : ''}`); } catch (e) { grid.replaceChildren(h('p', { text: `Could not load share links: ${e.message}` })); return; }
    pinBox.replaceChildren(h('span.muted', { text: 'Presenter PIN' }), h('b.share-pin-code', { text: data.pin }), h('button.btn.icon.tiny', { title: 'Copy PIN', text: '⧉', on: { click: () => copyText(data.pin, { ok: 'PIN copied' }) } }),
      h('span.muted', { text: `Deck code: ${data.token}` }));
    grid.replaceChildren(...LINKS.map(({ k, title, hint }) => card(k, title, hint, data.urls[k], data.qr[k], data.title)));
  }

  function card(k, title, hint, url, qr, deckTitle) {
    const text = `${deckTitle || 'StageSync'} · ${title}`;
    const input = h('input', { value: url, readOnly: true });
    input.addEventListener('focus', () => input.select());
    const qrImg = h('img.share-qr', { src: qr, alt: `QR code for the ${title} link`, width: 148, height: 148, title: 'Scan with a phone camera' });
    const big = () => { const mm = modal(`${title} QR code`); mm.body.append(h('img', { src: qr, alt: '', style: { width: '100%', maxWidth: '420px', imageRendering: 'pixelated', display: 'block', margin: '0 auto' } }), h('p.muted', { text: url, style: { textAlign: 'center', wordBreak: 'break-all' } })); };
    qrImg.addEventListener('click', big);
    const actions = h('div.row.share-actions', {},
      h('button.btn', { text: '⧉ Copy link', on: { click: () => copyText(url, { ok: 'Link copied' }) } }),
      navigator.share ? h('button.btn.primary', { text: '↗ Share…', on: { click: () => navigator.share({ title: text, text, url }).catch(() => {}) } }) : null,
      h('a.btn', { href: url, target: '_blank', rel: 'noopener', text: 'Open ↗' }));
    const targets = h('div.share-targets', {}, ...SHARE_TARGETS.map((t) => h('a.share-target', {
      href: isMobile() && t.mobile ? t.mobile(url, text) : t.url(url, text), target: t.id === 'email' || t.id === 'sms' ? null : '_blank', rel: 'noopener noreferrer', title: `Share via ${t.label}`, 'data-t': t.id,
      on: t.copyFirst && !isMobile() ? { click: () => { copyText(url, { ok: 'Link copied: paste it in Messenger' }); } } : null,
    }, h('span.st-ico', { text: ICON[t.id] }), h('span', { text: t.label }))));
    return h('div.share-card.glass', { 'data-k': k },
      qrImg,
      h('div.share-body', {}, h('b', { text: title }), h('small.muted', { text: hint }), input, actions, targets));
  }

  pinToggle.addEventListener('change', load);
  await load();
  return m;
}
