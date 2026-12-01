// Crew ↔ presenter message log (docs/ARCHITECTURE.md → "Messages").
// One log per room: the last MAX_MESSAGES messages, kept by the LiveRoom and persisted with the live
// state, but never part of `state` and never sent to public sockets.
//
// Message: { id, text (≤ 500), at, from: { id: socketId, role: 'crew'|'presenter', name }, to }
//   to = 'all' (crew + presenter) | 'crew' | 'presenter' | <socketId>
// The sender always sees their own message. Routing rules live in canSee(), used both for the
// live `msg` event and for msg:history / the join ack, so both always agree.
import { newId } from './tokens.js';

export const MAX_MESSAGES = 200;
export const MAX_TEXT = 500;
const GROUPS = ['all', 'crew', 'presenter'];

// The message "role" of a socket: anyone on the presenter console, or with presenter (PIN) access,
// is the presenter; every other crew/presenter-access socket is crew.
export const msgRole = ({ role, access }) => (role === 'presenter' || access === 'presenter' ? 'presenter' : 'crew');

// viewer: { id, role, access } (a presence entry). Public sockets never see anything.
export function canSee(msg, viewer) {
  if (!msg || !viewer || viewer.access === 'public' || !viewer.access) return false;
  if (msg.from?.id === viewer.id) return true;
  if (msg.to === 'all') return true;
  if (msg.to === 'crew') return msgRole(viewer) === 'crew';
  if (msg.to === 'presenter') return msgRole(viewer) === 'presenter';
  return msg.to === viewer.id;
}

export const isGroup = (to) => GROUPS.includes(to);

export function makeMessage(text, from, to = 'all') {
  return {
    id: newId(),
    text: String(text ?? '').trim().slice(0, MAX_TEXT),
    at: Date.now(),
    from: { id: String(from?.id || ''), role: msgRole(from || {}), name: String(from?.name || '').slice(0, 40) || msgRole(from || {}) },
    to: String(to || 'all'),
  };
}

export class MessageLog {
  constructor(saved) {
    this.list = Array.isArray(saved) ? saved.filter((m) => m && typeof m.text === 'string').slice(-MAX_MESSAGES) : [];
  }

  add(msg) {
    this.list.push(msg);
    if (this.list.length > MAX_MESSAGES) this.list.splice(0, this.list.length - MAX_MESSAGES);
    return msg;
  }

  visibleTo(viewer) { return this.list.filter((m) => canSee(m, viewer)); }

  toJSON() { return this.list; }
}
