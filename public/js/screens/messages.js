// Pure helpers for the addressed message log (contract §1), used by the presenter's message drawer.
// No DOM here, so test/screenHelpers.test.js can import it in Node.
//   Message: { id, text, at, from: { id: socketId, role: 'crew'|'presenter', name }, to: 'all'|'crew'|'presenter'|<socketId> }
//   me: { socketId, ids: Set of message ids this client sent }

export const isMine = (m, me) => !!m && ((me?.ids && me.ids.has(m.id)) || (!!me?.socketId && m.from?.id === me.socketId));

// Messages from others newer than `lastRead` (epoch ms).
export const unreadCount = (list, me, lastRead = 0) => (list || []).filter((m) => !isMine(m, me) && (m.at || 0) > lastRead).length;

const roleName = (role) => ({ crew: 'Crew', presenter: 'Presenter', editor: 'Crew', view: 'Monitor', live: 'Projector' })[role] || 'Someone';

export function fromLabel(m, me) {
  if (isMine(m, me)) return 'You';
  const name = String(m?.from?.name || '').trim();
  const role = roleName(m?.from?.role);
  if (!name) return role;
  return name.toLowerCase() === role.toLowerCase() ? name : `${name} (${role.toLowerCase()})`;
}

export function toLabel(to, presence = [], selfId = null) {
  if (to === 'all') return 'Everyone';
  if (to === 'crew') return 'Crew';
  if (to === 'presenter') return 'Presenter';
  if (selfId && to === selfId) return 'You';
  const p = (presence || []).find((x) => x.id === to);
  return p ? (p.name || roleName(p.access)) : 'Direct';
}

// Recipient picker: Everyone, Crew, then each crew member (editor/studio sockets with crew access)
// and every other presenter console. Projectors and public screens can't read messages, so they're
// left out. addressed = false (older server): only "Crew" is possible.
export function recipientOptions(presence = [], selfId = null, { addressed = true } = {}) {
  if (!addressed) return [{ value: 'crew', label: 'Crew (all)' }];
  const out = [{ value: 'all', label: 'Everyone' }, { value: 'crew', label: 'Crew (all)' }];
  const people = (presence || []).filter((p) => p && p.id && p.id !== selfId && (p.access === 'crew' || p.access === 'presenter') && (p.role === 'editor' || p.role === 'presenter'));
  people.sort((a, b) => (a.access === b.access ? String(a.name || '').localeCompare(String(b.name || '')) : a.access === 'crew' ? -1 : 1));
  const seen = new Map();
  for (const p of people) {
    const base = p.name || (p.access === 'crew' ? 'Crew member' : 'Presenter');
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.push({ value: p.id, label: `${p.access === 'crew' ? '👤' : '🎤'} ${base}${n > 1 ? ` #${n}` : ''}` });
  }
  return out;
}

// state.message.by / crewMessage.by: a string ('crew', a name) or, from msg:send, a sender object.
export function byName(by, fallback = 'crew') {
  const n = by && typeof by === 'object' ? String(by.name || '').trim() : String(by || '').trim();
  return n && n.toLowerCase() !== fallback ? n : fallback;
}

// A message object for the local log, built from an old-style state.message / state.crewMessage.
export function legacyMessage(m, fromRole = 'crew') {
  return {
    id: `s${m.at}`,
    text: String(m.text || ''),
    at: Number(m.at) || Date.now(),
    from: { id: (m.by && typeof m.by === 'object' && m.by.id) || null, role: fromRole, name: byName(m.by, fromRole) === fromRole ? (fromRole === 'crew' ? 'Crew' : 'Presenter') : byName(m.by, fromRole) },
    to: fromRole === 'crew' ? 'presenter' : 'crew',
  };
}

// The same message often arrives twice (the `msg` event and the state.message banner). Treat the
// same text within `ms` as one alert.
export const sameAlert = (banner, text, now = Date.now(), ms = 4000) => !!banner && banner.text === text && now - banner.at < ms;
