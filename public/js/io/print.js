// Print view for PDF export (opened by printDeck() in io.js). The deck arrives as JSON in
// <script type="application/json" id="deck">; this module renders every visible slide on its own
// 1920×1080 page and opens the print dialog. A file rather than an inline script: the print window
// inherits the editor's CSP (script-src 'self').
const deck = JSON.parse(document.getElementById('deck').textContent);
const steps = (s) => (s.elements || []).reduce((n, e) => n + (e.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);
const msg = document.getElementById('msg');
try {
  const R = await import('/public/js/render/renderer.js');
  R.loadDeckFonts?.(deck);
  for (const slide of deck.slides.filter((s) => !s.hidden)) {
    const host = document.createElement('div');
    host.className = 'page';
    document.body.appendChild(host);
    const stage = R.createStage(host, { interactive: false, fit: 'contain' });
    R.applyDeckTheme?.(host, deck);
    stage.render(slide, deck, { step: steps(slide), animate: false });
  }
  document.querySelectorAll('video').forEach((v) => { v.pause?.(); v.removeAttribute('autoplay'); });
  await document.fonts?.ready;
  await Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 8000); }))));
  await new Promise((r) => setTimeout(r, 600));
  msg.remove();
  window.print();
} catch (e) {
  msg.textContent = `Could not load the slide renderer: ${e.message}`;
}
