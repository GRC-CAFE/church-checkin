import http from 'node:http';
import { healthSnapshot } from './health.js';

export function createApp({ db, config }) {
  return http.createServer((req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, healthSnapshot(db, config));
      }

      return sendJson(res, 404, { error: 'not_found' });
    } catch (err) {
      console.error('[app] unhandled error:', err);
      return sendJson(res, 500, { error: 'internal_error' });
    }
  });
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'x-content-type-options': 'nosniff',
  });
  res.end(payload);
}
