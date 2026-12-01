// Speaker notes panel under the canvas (contract §6 "Step notes").
//   Whole slide  → slide.notes only (the classic single field).
//   Per click step → slide.notesMode = 'steps' and slide.stepNotes[i] for each click step i
//                    (0 = on entry, before the first click). The whole-slide notes stay too: the presenter
//                    shows them collapsed beneath the current step's note.
// Step count comes from the slide's click animations (render/animate.js buildTimeline), so the list
// grows / shrinks as the crew adds or removes "On click" animations. Extra stored steps are kept (and
// shown greyed) so nothing is lost when an animation is removed by mistake.
import { store } from './state.js';
import { buildTimeline } from '../render/animate.js';
import { h } from './ui.js';
import { elementLabel } from './elementlist.js';

export function mountNotes(root) {
  const modeBtns = {
    slide: h('button.seg-btn', { type: 'button', text: 'Whole slide', title: 'One set of notes for the whole slide' }),
    steps: h('button.seg-btn', { type: 'button', text: 'Per click step', title: 'Separate notes for each click step (the presenter shows the note of the current step)' }),
  };
  const head = h('div.notes-head', {},
    h('label.panel-title', { for: 'notes-input', text: 'Speaker notes' }),
    h('div.seg', { role: 'group', 'aria-label': 'Notes mode' }, h('span.seg-label.muted', { text: 'Notes:' }), modeBtns.slide, modeBtns.steps),
    h('div.grow'),
    h('span.notes-hint.muted')); // filled in steps mode
  const whole = h('textarea#notes-input', { placeholder: 'Notes for the presenter console…' });
  const wholeWrap = h('div.notes-whole', {}, h('span.notes-sub.muted.hidden', { text: 'Whole slide (always shown, collapsed under the step note)' }), whole);
  const steps = h('div.notes-steps.scroll.hidden');
  root.replaceChildren(head, h('div.notes-body', {}, steps, wholeWrap));

  const hint = head.querySelector('.notes-hint');
  const sub = wholeWrap.querySelector('.notes-sub');
  let lastSig = '';

  const setMode = (mode) => {
    store.editSlide((s) => {
      s.notesMode = mode;
      if (mode === 'steps' && !Array.isArray(s.stepNotes)) s.stepNotes = null;
    }, { render: false });
    draw(true);
  };
  modeBtns.slide.addEventListener('click', () => setMode('slide'));
  modeBtns.steps.addEventListener('click', () => setMode('steps'));

  whole.addEventListener('input', () => store.editSlide((s) => { s.notes = whole.value; }, { coalesce: 'notes', render: false }));

  // Describe what step i shows: the elements whose animations run in that click group.
  function stepLabel(slide, tl, i) {
    if (i === 0) return 'On entry (before the first click)';
    const byId = new Map(slide.elements.map((e) => [e.id, e]));
    const names = [...new Set((tl.groups[i] || []).map((g) => byId.get(g.elId)).filter(Boolean).map((e) => elementLabel(e, 18)))];
    return `Click ${i}${names.length ? ` · ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}` : ''}`;
  }

  function draw(force = false) {
    const s = store.currentSlide();
    const mode = s?.notesMode === 'steps' ? 'steps' : 'slide';
    modeBtns.slide.classList.toggle('on', mode === 'slide');
    modeBtns.steps.classList.toggle('on', mode === 'steps');
    modeBtns.slide.setAttribute('aria-pressed', String(mode === 'slide'));
    modeBtns.steps.setAttribute('aria-pressed', String(mode === 'steps'));
    root.classList.toggle('steps-mode', mode === 'steps');
    if (document.activeElement !== whole) whole.value = s?.notes || '';
    steps.classList.toggle('hidden', mode !== 'steps');
    sub.classList.toggle('hidden', mode !== 'steps');
    if (!s || mode !== 'steps') { hint.textContent = ''; lastSig = ''; return; }

    const tl = buildTimeline(s);
    const stored = Array.isArray(s.stepNotes) ? s.stepNotes : [];
    const count = Math.max(tl.steps + 1, stored.length);
    hint.textContent = `${tl.steps} click step${tl.steps === 1 ? '' : 's'} · step 0 = on entry`;
    // Don't rebuild under the caret: only redraw when the structure changed (or forced).
    const sig = `${s.id}|${count}|${tl.steps}|${tl.groups.map((g) => g.map((x) => x.elId).join(',')).join(';')}`;
    if (!force && sig === lastSig && steps.contains(document.activeElement)) return;
    if (!force && sig === lastSig) {
      steps.querySelectorAll('textarea').forEach((ta) => { if (ta !== document.activeElement) ta.value = stored[Number(ta.dataset.step)] || ''; });
      return;
    }
    lastSig = sig;
    const scroll = steps.scrollTop;
    steps.replaceChildren();
    for (let i = 0; i < count; i++) {
      const extra = i > tl.steps;
      const ta = h('textarea', { rows: 2, 'data-step': String(i), placeholder: i === 0 ? 'What to say as the slide appears…' : `What to say after click ${i}…`, value: stored[i] || '' });
      ta.addEventListener('input', () => store.editSlide((sl) => {
        const arr = Array.isArray(sl.stepNotes) ? [...sl.stepNotes] : [];
        while (arr.length <= i) arr.push('');
        arr[i] = ta.value;
        sl.stepNotes = arr;
      }, { coalesce: `stepnotes:${i}`, render: false }));
      steps.append(h(`div.step-note${extra ? '.extra' : ''}`, {},
        h('span.step-no', { text: String(i) }),
        h('div.step-main', {}, h('span.step-label.muted', { text: extra ? `Step ${i} (no click step any more: kept, not shown)` : stepLabel(s, tl, i) }), ta)));
    }
    steps.scrollTop = scroll;
  }

  store.on('select', () => draw(true));
  store.on('deck', () => draw(false));
  store.on('slide', () => draw(false));
  return { draw };
}
