// Undo / redo as whole-deck snapshots. Decks are small (a few hundred KB at most), and snapshots make
// undo exact across every kind of edit. Rapid edits with the same coalesce key (dragging, typing,
// slider scrubbing) collapse into one step.
const LIMIT = 120;
const COALESCE_MS = 900;

let undoStack = [];
let redoStack = [];
let lastKey = null;
let lastAt = 0;
let restore = null; // (deck) => void, set by main.js

export const history = {
  onRestore(fn) { restore = fn; },

  record(deck, key = null) {
    if (!deck) return;
    const now = Date.now();
    if (key && key === lastKey && now - lastAt < COALESCE_MS) { lastAt = now; return false; }
    undoStack.push(JSON.stringify(deck));
    if (undoStack.length > LIMIT) undoStack.shift();
    redoStack = [];
    lastKey = key;
    lastAt = now;
    return true;
  },

  // Undo the last record() when the edit turned out to be a no-op.
  drop() { undoStack.pop(); lastKey = null; },

  // Break coalescing (e.g. on pointerup) so the next drag is its own step.
  seal() { lastKey = null; },

  undo(deck) {
    if (!undoStack.length) return false;
    redoStack.push(JSON.stringify(deck));
    restore?.(JSON.parse(undoStack.pop()));
    lastKey = null;
    return true;
  },

  redo(deck) {
    if (!redoStack.length) return false;
    undoStack.push(JSON.stringify(deck));
    restore?.(JSON.parse(redoStack.pop()));
    lastKey = null;
    return true;
  },

  get canUndo() { return undoStack.length > 0; },
  get canRedo() { return redoStack.length > 0; },
  clear() { undoStack = []; redoStack = []; lastKey = null; },
};
