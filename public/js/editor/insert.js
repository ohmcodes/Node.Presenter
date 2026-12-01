// Insert menu: text, shapes, media uploads, embeds, code, charts, tables, icons, graphics, stickers.
// Uploads go to POST /api/decks/:token/media (multipart field `files`); the server adds them to
// deck.media and broadcasts the deck, so every crew member's media library updates too.
import { api, toast } from '../core/api.js';
import { store } from './state.js';
import { ops } from './ops.js';
import { h, popMenu, promptModal, closeMenu, esc } from './ui.js';
import { openGallery, insertMedia } from './gallery.js';
import { embedUrl } from '../render/elements.js';
import { openScriptureForm } from '../core/scriptureForm.js';

const SHAPES = [['rect', '▭'], ['ellipse', '◯'], ['triangle', '△'], ['star', '☆'], ['arrow', '➜'], ['line', '─'], ['callout', '💬'], ['hexagon', '⬡']];
const EMOJI = '😀 😂 😍 🤩 😎 🤔 😮 😢 😡 👍 👎 👏 🙌 🙏 💪 👀 🔥 ✨ ⭐ 🌟 💡 🎉 🎊 🎯 🏆 🚀 💯 ✅ ❌ ⚠️ ❤️ 💙 💚 💜 🧡 📈 📉 📊 📣 🔔 🎤 🎬 🎵 🎮 💻 📱 🌍 ⏰ ☕ 🍕'.split(' ');

export async function uploadFiles(files) {
  const fd = new FormData();
  for (const f of files) fd.append('files', f);
  toast(`Uploading ${files.length} file${files.length > 1 ? 's' : ''}…`);
  try {
    const r = await api(`/api/decks/${store.sync.token}/media`, { method: 'POST', body: fd });
    // Merge right away so the media library is current even before the deck broadcast arrives.
    for (const it of r.items || []) if (!store.deck.media.some((m) => m.id === it.id)) store.deck.media.push(it);
    toast('Upload complete', 'ok');
    return r.items || [];
  } catch (e) {
    toast(`Upload failed: ${e.message}`, 'error');
    return [];
  }
}

export function pickFiles(accept, { multiple = true } = {}) {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', accept, multiple });
    i.addEventListener('change', () => resolve([...i.files]));
    i.click();
  });
}

async function uploadAndInsert(accept) {
  const files = await pickFiles(accept);
  if (!files.length) return;
  const items = await uploadFiles(files);
  items.forEach((it, i) => { const el = insertMedia(it); if (el && i) ops.nudge(i * 40, i * 40); });
}

export const insert = {
  heading: () => ops.add('text', { w: 1400, h: 180, content: 'Heading', style: { fontFamily: 'var(--deck-font-heading)', fontSize: 96, fontWeight: 700, color: 'var(--deck-text)', valign: 'middle' } }),
  text: () => ops.add('text', { w: 1200, h: 300, content: '<p>Body text</p>', style: { fontFamily: 'var(--deck-font-body)', fontSize: 40, color: 'var(--deck-text)', lineHeight: 1.35 } }),
  bullets: () => ops.add('text', { w: 1200, h: 400, content: '<ul><li>First point</li><li>Second point</li><li>Third point</li></ul>', style: { fontFamily: 'var(--deck-font-body)', fontSize: 44, color: 'var(--deck-text)', lineHeight: 1.35 } }),
  shape: (shape) => ops.add('shape', { w: shape === 'line' ? 600 : 400, h: shape === 'line' ? 20 : 400, style: shape === 'line' ? { fill: 'var(--deck-accent)', strokeWidth: 8 } : { fill: 'var(--deck-accent)' }, props: { shape } }),
  // Scripture: pick version / book / chapter / verse and type or paste the message. It is saved to the
  // scripture bank and placed on the slide as the message with its reference underneath.
  scripture: () => openScriptureForm({
    token: store.sync.token,
    insertLabel: 'Save & add to slide',
    onInsert: ({ reference, version, text }) => ops.add('text', {
      w: 1500, h: 480,
      content: `<p>${esc(text)}</p><p><b>${esc(reference)} (${esc(version.toUpperCase())})</b></p>`,
      style: { fontFamily: 'var(--deck-font-body)', fontSize: 52, color: 'var(--deck-text)', lineHeight: 1.4, align: 'center', valign: 'middle' },
    }),
  }),
  image: () => uploadAndInsert('image/*'),
  video: () => uploadAndInsert('video/*'),
  audio: () => uploadAndInsert('audio/*'),
  async videoUrl() {
    const url = await promptModal('Video from URL', { label: 'Direct video file URL (.mp4/.webm). For YouTube/Vimeo use Embed.', placeholder: 'https://…/clip.mp4' });
    if (url) ops.add('video', { w: 1280, h: 720, props: { src: url.trim(), fit: 'contain', autoplay: true, loop: true, muted: true } });
  },
  async embed() {
    const url = await promptModal('Embed web content', { label: 'URL (YouTube, Vimeo, Google Slides/Forms, any https page that allows embedding)', placeholder: 'https://' });
    if (!url) return;
    if (!embedUrl(url)) { toast('Only http(s) URLs can be embedded', 'error'); return; }
    ops.add('embed', { w: 1280, h: 720, style: { radius: 12 }, props: { src: url.trim() } });
  },
  code: () => ops.add('code', { w: 1200, h: 500, content: 'function hello(name) {\n  // StageSync code block\n  return `Hello, ${name}!`;\n}', props: { language: 'js' }, style: { fontSize: 32 } }),
  chart: (kind = 'bar') => ops.add('chart', { w: 1000, h: 600, style: { color: 'var(--deck-text)' }, props: { kind, data: [['Q1', 30], ['Q2', 45], ['Q3', 60], ['Q4', 80]] } }),
  table: () => ops.add('table', { w: 1200, h: 400, content: JSON.stringify([['Name', 'Role', 'Status'], ['Alex', 'Host', 'Ready'], ['Sam', 'Speaker', 'On stage']]), style: { fontSize: 30 } }),
  emoji: (ch) => ops.add('text', { w: 300, h: 300, content: ch, style: { fontSize: 220, align: 'center', valign: 'middle' } }),
  live: (kind) => ops.add('text', { w: 800, h: 260, content: kind === 'clock' ? '00:00' : '05:00', style: { fontFamily: 'Orbitron', fontSize: 180, fontWeight: 700, align: 'center', valign: 'middle', color: 'var(--deck-text)' }, props: { live: kind, minutes: 5 } }),
};

export function openInsertMenu(anchor) {
  const shapeRow = h('div.icon-grid', {}, ...SHAPES.map(([s, ic]) => h('button.icon-cell', { title: s, text: ic, on: { click: () => { closeMenu(); insert.shape(s); } } })));
  popMenu(anchor, [
    { header: 'Text' },
    { label: 'Heading', icon: 'H', action: insert.heading },
    { label: 'Text box', icon: 'T', action: insert.text },
    { label: 'Bulleted list', icon: '•', action: insert.bullets },
    { label: 'Scripture… (version, chapter, verse)', icon: '📖', action: insert.scripture },
    { label: 'Text style presets…', icon: 'Aa', action: () => openGallery('textStyles') },
    { header: 'Shapes' },
    { node: shapeRow },
    { header: 'Media' },
    { label: 'Image (upload)', icon: '🖼', action: insert.image },
    { label: 'Video (upload)', icon: '🎬', action: insert.video },
    { label: 'Video from URL', icon: '🔗', action: insert.videoUrl },
    { label: 'Audio (upload)', icon: '🔊', action: insert.audio },
    { label: 'Embed URL (YouTube, web)', icon: '🌐', action: insert.embed },
    { label: 'Media library…', icon: '📁', action: () => openGallery('media') },
    { header: 'Data & more' },
    { label: 'Code block', icon: '</>', action: insert.code },
    { label: 'Bar chart', icon: '📊', action: () => insert.chart('bar') },
    { label: 'Line chart', icon: '📈', action: () => insert.chart('line') },
    { label: 'Pie chart', icon: '◔', action: () => insert.chart('pie') },
    { label: 'Table', icon: '▦', action: insert.table },
    { label: 'Live clock', icon: '🕒', action: () => insert.live('clock') },
    { label: 'Countdown', icon: '⏱', action: () => insert.live('countdown') },
    { header: 'Library' },
    { label: 'Icons…', icon: '★', action: () => openGallery('graphics') },
    { label: 'Graphics & HUD…', icon: '◇', action: () => openGallery('graphics') },
    { label: 'Stickers & emoji…', icon: '😀', action: () => openEmoji(anchor) },
  ]);
}

export function openEmoji(anchor) {
  const grid = h('div.icon-grid.emoji', {}, ...EMOJI.map((e) => h('button.icon-cell', { text: e, on: { click: () => { closeMenu(); insert.emoji(e); } } })));
  popMenu(anchor, [{ header: 'Emoji (inserted as text)' }, { node: grid }, '-', { label: 'Sticker graphics…', icon: '✦', action: () => openGallery('graphics') }]);
}

// Files dropped on the canvas: upload then insert at the drop point.
store.on('drop-files', async ({ files, at }) => {
  const ok = files.filter((f) => /^(image|video|audio)\//.test(f.type));
  if (!ok.length) { toast('Drop images, video or audio files', 'error'); return; }
  const items = await uploadFiles(ok);
  items.forEach((it) => insertMedia(it, at));
});
