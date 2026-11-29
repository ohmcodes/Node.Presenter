// Share modal: live / view / presenter links with copy buttons, QR codes, the PIN, and a popup
// "open live window" the user can drag to the projector. Editor links are never shown here.
import { api, toast, esc } from '../core/api.js';

const LINKS = [
  { k: 'live', title: 'Live output', hint: 'Projector / TV. Public, read-only.' },
  { k: 'view', title: 'Crew monitor', hint: 'Follows preview. Add ?follow=program to follow the on-air slide.' },
  { k: 'presenter', title: 'Presenter console', hint: 'Includes the PIN. Share only with the presenter.' },
];

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied', 'ok', 1500); }
  catch {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); toast('Copied', 'ok', 1500); } catch { toast('Copy failed', 'error'); }
    t.remove();
  }
}

export function openLiveWindow(url) {
  const w = window.open(url, `stagesync-live-${Date.now()}`, 'popup=yes,width=1280,height=720,left=80,top=80,menubar=no,toolbar=no,location=no,status=no,resizable=yes');
  if (!w) toast('Popup blocked: allow popups for this site, or copy the live link.', 'error', 5000);
  return w;
}

export async function openShare(sync) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = '<div class="modal glass st-share"><div class="row"><h2 class="grow">Share</h2><button class="btn icon" data-close title="Close">✕</button></div><div class="muted">Loading…</div></div>';
  document.body.appendChild(back);
  const close = () => { back.remove(); window.removeEventListener('keydown', onEsc); };
  const onEsc = (e) => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onEsc);
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });

  let data;
  try { data = await api(`/api/decks/${encodeURIComponent(sync.token)}/share`); }
  catch (e) { back.querySelector('.muted').textContent = `Could not load share links: ${e.message}`; return; }

  const modal = back.querySelector('.modal');
  modal.innerHTML = `<div class="row"><h2 class="grow">Share</h2><button class="btn icon" data-close title="Close">✕</button></div>
    <div class="st-pin"><span class="muted">Presenter PIN</span><b>${esc(data.pin)}</b><button class="btn icon" data-copy="${esc(data.pin)}" title="Copy PIN">⧉</button></div>
    <div class="st-share-grid">${LINKS.map(({ k, title, hint }) => `
      <div class="st-share-card">
        <img src="${esc(data.qr?.[k] || '')}" alt="QR code for the ${esc(title)} link" width="128" height="128">
        <div class="col grow" style="min-width:0">
          <b>${esc(title)}</b><span class="muted" style="font-size:12px">${esc(hint)}</span>
          <input readonly value="${esc(data.urls[k])}" data-select-all>
          <div class="row"><button class="btn" data-copy="${esc(data.urls[k])}">⧉ Copy</button>
            ${k === 'live' ? `<button class="btn primary" data-popup="${esc(data.urls[k])}" title="Opens a resizable window: drag it to the projector, then press F">⧉ Open live window</button>` : `<a class="btn" href="${esc(data.urls[k])}" target="_blank" rel="noopener">Open ↗</a>`}
          </div>
        </div>
      </div>`).join('')}</div>
    <p class="st-warn">🔒 The <b>editor link</b> contains the edit key and gives full control. Keep it private: it is not shown here. Anyone with the presenter link can navigate the show.</p>`;
  modal.querySelectorAll('[data-select-all]').forEach((i) => i.addEventListener('focus', () => i.select()));
  modal.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy);
    const p = e.target.closest('[data-popup]'); if (p) openLiveWindow(p.dataset.popup);
  });
}
