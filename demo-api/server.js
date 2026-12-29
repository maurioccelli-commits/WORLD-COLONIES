'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 10000);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://world-colonies-open-demo.onrender.com';
const MAX_BODY_BYTES = 32 * 1024;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_EVENTS_PER_SESSION = 120;
const buckets = new Map();

function send(res, status, payload, origin) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': origin || ALLOWED_ORIGIN,
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'vary': 'Origin'
  });
  res.end(JSON.stringify(payload));
}

function validEvent(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return false;
  if (event.schemaVersion !== 1) return false;
  if (typeof event.sessionId !== 'string' || !/^[a-zA-Z0-9_-]{12,80}$/.test(event.sessionId)) return false;
  if (typeof event.eventId !== 'string' || event.eventId.length > 100) return false;
  if (typeof event.eventType !== 'string' || !/^[a-z][a-z0-9_]{1,48}$/.test(event.eventType)) return false;
  if (typeof event.occurredAt !== 'string' || Number.isNaN(Date.parse(event.occurredAt))) return false;
  if (event.data !== undefined && (typeof event.data !== 'object' || event.data === null || Array.isArray(event.data))) return false;
  if (event.state !== undefined && (typeof event.state !== 'object' || event.state === null || Array.isArray(event.state))) return false;
  if (event.diagnostics !== undefined && !Array.isArray(event.diagnostics)) return false;
  return true;
}

function allowSession(sessionId) {
  const now = Date.now();
  let bucket = buckets.get(sessionId);
  if (!bucket || now - bucket.startedAt >= WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    buckets.set(sessionId, bucket);
  }
  bucket.count += 1;
  if (buckets.size > 5000) {
    for (const [key, value] of buckets) if (now - value.startedAt >= WINDOW_MS) buckets.delete(key);
  }
  return bucket.count <= MAX_EVENTS_PER_SESSION;
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && origin !== ALLOWED_ORIGIN) return send(res, 403, { ok: false, error: 'origin_not_allowed' }, ALLOWED_ORIGIN);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': ALLOWED_ORIGIN,
      'access-control-allow-methods': 'POST, GET, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '600',
      'vary': 'Origin'
    });
    return res.end();
  }

  if (req.method === 'GET' && req.url === '/healthz') {
    return send(res, 200, { ok: true, service: 'world-colonies-demo-telemetry', version: 1 }, ALLOWED_ORIGIN);
  }

  if (req.method !== 'POST' || req.url !== '/api/events') {
    return send(res, 404, { ok: false, error: 'not_found' }, ALLOWED_ORIGIN);
  }

  let size = 0;
  const chunks = [];
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      send(res, 413, { ok: false, error: 'payload_too_large' }, ALLOWED_ORIGIN);
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    let event;
    try {
      event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return send(res, 400, { ok: false, error: 'invalid_json' }, ALLOWED_ORIGIN);
    }
    if (!validEvent(event)) return send(res, 400, { ok: false, error: 'invalid_event_schema' }, ALLOWED_ORIGIN);
    if (!allowSession(event.sessionId)) return send(res, 429, { ok: false, error: 'session_rate_limited' }, ALLOWED_ORIGIN);

    const record = {
      logType: 'world_colonies_demo_event',
      receivedAt: new Date().toISOString(),
      eventId: event.eventId,
      sessionId: event.sessionId,
      eventType: event.eventType,
      occurredAt: event.occurredAt,
      page: typeof event.page === 'string' ? event.page.slice(0, 60) : 'open-demo',
      state: event.state || null,
      diagnostics: Array.isArray(event.diagnostics) ? event.diagnostics.slice(0, 30) : [],
      data: event.data || {}
    };
    console.log(JSON.stringify(record));
    return send(res, 202, { ok: true, accepted: true, eventId: event.eventId }, ALLOWED_ORIGIN);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(JSON.stringify({ logType: 'service_start', service: 'world-colonies-demo-telemetry', port: PORT }));
});
