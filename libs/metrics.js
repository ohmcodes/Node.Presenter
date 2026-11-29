// Prometheus metrics (GET /metrics) + helpers used by sockets and routes.
import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: 'stagesync_' });

export const m = {
  connections: new client.Gauge({ name: 'stagesync_socket_connections', help: 'Connected sockets by role', labelNames: ['role'], registers: [registry] }),
  activeRooms: new client.Gauge({ name: 'stagesync_active_decks', help: 'Decks with at least one connected client', registers: [registry] }),
  decksTotal: new client.Gauge({ name: 'stagesync_decks_total', help: 'Decks stored', registers: [registry] }),
  events: new client.Counter({ name: 'stagesync_socket_events_total', help: 'Socket events handled', labelNames: ['event'], registers: [registry] }),
  slideChanges: new client.Counter({ name: 'stagesync_program_changes_total', help: 'Program (on-air) slide changes', labelNames: ['kind'], registers: [registry] }),
  latency: new client.Histogram({ name: 'stagesync_client_rtt_ms', help: 'Socket round-trip time reported by clients', labelNames: ['role'], buckets: [5, 10, 25, 50, 100, 200, 400, 800, 1600], registers: [registry] }),
  importDuration: new client.Histogram({ name: 'stagesync_import_seconds', help: 'Import duration', labelNames: ['format', 'ok'], buckets: [0.1, 0.5, 1, 2, 5, 10, 30, 60], registers: [registry] }),
  exportDuration: new client.Histogram({ name: 'stagesync_export_seconds', help: 'Export duration', labelNames: ['format', 'ok'], buckets: [0.1, 0.5, 1, 2, 5, 10, 30], registers: [registry] }),
  httpRequests: new client.Counter({ name: 'stagesync_http_requests_total', help: 'HTTP requests', labelNames: ['method', 'status'], registers: [registry] }),
};

// Wrap an async job and record its duration into a histogram.
export async function timed(hist, labels, fn) {
  const end = hist.startTimer(labels);
  try { const r = await fn(); end({ ok: 'true' }); return r; } catch (e) { end({ ok: 'false' }); throw e; }
}
