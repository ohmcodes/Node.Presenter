// Time-per-slide analytics from the slide_views table (written by LiveRoom.onSlideChange).
import { getDb } from '../libs/db.js';

export function slideStats(token, deck) {
  const rows = getDb().prepare('SELECT slide_id, temp, COUNT(*) AS views, SUM(ms) AS total, MIN(started_at) AS first FROM slide_views WHERE token = ? GROUP BY slide_id, temp').all(token);
  const titleOf = (id, temp) => {
    const list = temp ? deck.tempSlides : deck.slides;
    const i = list.findIndex((s) => s.id === id);
    return { index: i >= 0 && !temp ? i + 1 : null, title: i >= 0 ? (list[i].title || `Slide ${i + 1}`) : '(deleted)' };
  };
  const slides = rows.map((r) => ({ slideId: r.slide_id, temp: !!r.temp, views: r.views, totalMs: r.total, avgMs: r.views ? r.total / r.views : 0, ...titleOf(r.slide_id, r.temp) }))
    .sort((a, b) => (a.index ?? 1e9) - (b.index ?? 1e9));
  const session = getDb().prepare('SELECT MIN(started_at) AS start, MAX(started_at + ms) AS end, SUM(ms) AS total FROM slide_views WHERE token = ?').get(token);
  return { slides, session: { start: session.start, end: session.end, totalMs: session.total || 0 } };
}
