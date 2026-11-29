// Studio → Stats tab: time per slide (bar list), session duration, CSV download.
import { api, esc } from '../core/api.js';
import { fmtDuration } from '../screens/common.js';

export function mountStats(el, sync) {
  el.innerHTML = `<div class="row" style="margin-bottom:10px"><button class="btn" data-act="refresh">↻ Refresh</button>
    <a class="btn" data-act="csv" href="/api/decks/${encodeURIComponent(sync.token)}/stats.csv" download>⭳ CSV</a>
    <span class="grow"></span><span class="muted" data-out="session"></span></div>
    <div class="st-bars" data-out="bars"><div class="muted">Loading…</div></div>`;
  const out = (k) => el.querySelector(`[data-out=${k}]`);

  async function load() {
    try {
      const data = await api(`/api/decks/${encodeURIComponent(sync.token)}/stats`);
      const ses = data.session || {};
      const span = ses.start && ses.end ? ses.end - ses.start : 0;
      out('session').textContent = `Session ${fmtDuration(span)} · on-air time ${fmtDuration(ses.totalMs || 0)}`;
      const slides = data.slides || [];
      if (!slides.length) { out('bars').innerHTML = '<div class="muted">No data yet. Time per slide is recorded while the show is ON AIR.</div>'; return; }
      const max = Math.max(...slides.map((s) => s.totalMs || 0), 1);
      out('bars').innerHTML = slides.map((s) => `<div class="st-bar-row" title="${s.views} view(s), avg ${fmtDuration(s.avgMs)}">
        <span class="lbl">${s.temp ? '<span class="badge temp" style="animation:none">T</span>' : esc(s.index ?? '–')}. ${esc(s.title)}</span>
        <span class="track"><span class="fill${s.temp ? ' temp' : ''}" style="width:${((s.totalMs || 0) / max * 100).toFixed(1)}%"></span></span>
        <span class="val">${fmtDuration(s.totalMs || 0)} <span class="muted">×${s.views}</span></span></div>`).join('');
    } catch (e) { out('bars').innerHTML = `<div class="muted">Could not load stats: ${esc(e.message)}</div>`; }
  }
  el.addEventListener('click', (e) => { if (e.target.closest('[data-act=refresh]')) load(); });
  return { load };
}
