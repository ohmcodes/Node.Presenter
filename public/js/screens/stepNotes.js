// Step notes (contract §6), DOM-free so tests can import it in Node.
const clickSteps = (slide) => (slide?.elements || []).reduce((n, el) => n + (el.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);

// Notes for the current click step (contract §6). In notesMode 'steps' the note is stepNotes[step],
// falling back to the whole-slide notes when that step has none.
//   → { steps: bool, step, total, text, slideNotes, fallback }
export function stepNotesView(slide, step = 0) {
  const notes = String(slide?.notes || '');
  if (slide?.notesMode !== 'steps' || !Array.isArray(slide.stepNotes)) return { steps: false, step, total: 0, text: notes, slideNotes: notes, fallback: false };
  const total = Math.max(clickSteps(slide), slide.stepNotes.length - 1, 0);
  const s = Math.max(0, Math.min(Number(step) || 0, total));
  const own = String(slide.stepNotes[s] ?? '');
  const has = own.replace(/<[^>]*>/g, '').trim() !== '';
  return { steps: true, step: s, total, text: has ? own : notes, slideNotes: notes, fallback: !has };
}

// Notes → one line of plain text (captions, previews).
export const plainText = (html) => String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
