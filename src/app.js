import http from 'node:http';
import { currentAdmin, ensureAdmin, loadSecret } from './auth.js';
import { healthSnapshot } from './health.js';
import { readForm, redirect, sendHtml, sendJson } from './http.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAttendanceRoutes } from './routes/attendance.js';
import { registerDeviceRoutes } from './routes/devices.js';
import { registerImportExportRoutes } from './routes/importExport.js';
import { registerMemberRoutes } from './routes/members.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerSessionRoutes } from './routes/sessions.js';
import { registerStatsRoutes } from './routes/stats.js';
import { createRouter } from './router.js';

export function createApp({ db, config }) {
  const secret = loadSecret(config);
  ensureAdmin(db, config);

  const router = createRouter();
  const ctx = { db, config, secret };
  registerAdminRoutes(router, ctx);
  registerMemberRoutes(router, ctx);
  registerImportExportRoutes(router, ctx);
  registerSessionRoutes(router, ctx);
  registerPublicRoutes(router, ctx);
  registerAttendanceRoutes(router, ctx);
  registerStatsRoutes(router, ctx);
  registerDeviceRoutes(router, ctx);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, healthSnapshot(db, config));
      }

      const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/');
      const isLoginPath = pathname === '/admin/login';
      if (isAdminPath && !isLoginPath) {
        const admin = currentAdmin(req, db, secret);
        if (!admin) return redirect(res, '/admin/login');
        req.admin = admin;
      }

      const match = router.match(req.method, pathname);
      if (match) {
        return await match.handler(req, res, { params: match.params, url });
      }

      if (isAdminPath) {
        return sendHtml(res, 404, '<h1>找不到頁面</h1>');
      }
      return sendJson(res, 404, { error: 'not_found' });
    } catch (err) {
      console.error('[app] unhandled error:', err);
      return sendJson(res, 500, { error: 'internal_error' });
    }
  });
}

export { readForm };
