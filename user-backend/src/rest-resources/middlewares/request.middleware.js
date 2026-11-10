// src/rest-resources/middlewares/request.middleware.js
import { createHash, randomUUID } from 'crypto';
import bus from '@src/events/event.bus.js';
import { EVENTS } from '@src/events/event.types.js';
import { Logger } from '@src/utils/logger.js';

// ---- Read-through HTTP cache for list/report GETs -------------------------
// The DB is hit only when data has actually changed — not on every GET.
// A successful response body is cached under its full URL with a strong
// ETag. The cache is busted automatically by the process-local event bus:
// every write handler emits ENTITY_CREATED / ENTITY_UPDATED / ENTITY_DELETED
// (orders, expenses, old payments, customers, …) and any of those events
// clears the cache. A TTL bounds staleness as a safety net.
//
// Only user-agnostic, read-only list/report endpoints are cacheable —
// anything per-user (auth, profile) or entity-detail is not.
const CACHE_TTL_MS = 5 * 60 * 1000; // safety net; events normally bust sooner
const CACHE_MAX_ENTRIES = 500; // bound memory on long-running processes

const CACHEABLE_PATHS = [
  '/api/v1/orders', // day list (exact — not /:id details)
  '/api/v1/expenses',
  '/api/v1/old-payments',
  '/api/v1/customers', // khata index (exact)
  '/api/v1/customers/lookup',
  /^\/api\/v1\/customers\/[^/]+\/orders$/, // one customer's history
  '/api/v1/reports/monthly',
  '/api/v1/reports/months',
  '/api/v1/reports/pending-customers'
];

const isCacheable = (req) =>
  req.method === 'GET' && CACHEABLE_PATHS.some((p) =>
    typeof p === 'string' ? req.path === p : p.test(req.path)
  );

const cache = new Map();

const pruneCache = () => {
  if (cache.size <= CACHE_MAX_ENTRIES) return;
  // Map iterates in insertion order — drop the oldest until under the cap.
  for (const key of cache.keys()) {
    cache.delete(key);
    if (cache.size <= CACHE_MAX_ENTRIES) break;
  }
};

// Any domain write invalidates everything — the data sets are small and the
// events carry no per-entity URL mapping, so a full clear is simplest and safe.
[EVENTS.ENTITY_CREATED, EVENTS.ENTITY_UPDATED, EVENTS.ENTITY_DELETED].forEach((event) => {
  bus.on(event, () => cache.clear());
});

// ----------------------------------------------------------------------------

export const requestMiddleware = (req, res, next) => {
  const startTime = Date.now();
  req.startTime = startTime;

  const traceId = req.headers['x-request-id'] || req.headers['x-trace-id'] || randomUUID();
  req.traceId = traceId;
  res.setHeader('x-request-id', traceId);

  const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  req.clientIp = clientIp;

  // Attach request-specific child logger
  req.logger = Logger.child({ traceId });

  if (isCacheable(req)) {
    const key = req.originalUrl;
    const hit = cache.get(key);

    if (hit && Date.now() - hit.ts <= CACHE_TTL_MS) {
      // Conditional request → 304 straight from memory (client reuses its copy)
      if (req.headers['if-none-match'] === hit.etag) {
        res.set('ETag', hit.etag);
        return res.status(304).end();
      }
      res.set('ETag', hit.etag);
      return res.status(hit.status).json(hit.body);
    }
    cache.delete(key);

    // Capture the outgoing response, then store it for the next caller.
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const etag = `"${createHash('sha1').update(JSON.stringify(body)).digest('base64')}"`;
        cache.set(key, { etag, status: res.statusCode, body, ts: Date.now() });
        res.set('ETag', etag);
        pruneCache();
      }
      return originalJson(body);
    };
  }

  next();
};

export default requestMiddleware;
