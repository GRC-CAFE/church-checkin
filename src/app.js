import http from 'node:http';
import { currentAdmin, ensureAdmin, loadSecret } from './auth.js';
import { healthSnapshot } from './health.js';
import { isSecureRequest, redirect, sendJson } from './http.js';
import { resolveLang, t } from './i18n.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAttendanceRoutes } from './routes/attendance.js';
import { registerDeviceRoutes } from './routes/devices.js';
import { registerImportExportRoutes } from './routes/importExport.js';
import { registerMemberRoutes } from './routes/members.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerSessionRoutes } from './routes/sessions.js';
import { registerStatsRoutes } from './routes/stats.js';
import { createRouter } from './router.js';

export async function createApp({ db, config, publicOnly = false }) {
  const secret = publicOnly ? null : loadSecret(config);
  if (!publicOnly) await ensureAdmin(db, config);

  const router = createRouter();
  const ctx = { db, config, secret, t };

  if (!publicOnly) {
    registerAdminRoutes(router, ctx);
    registerMemberRoutes(router, ctx);
    registerImportExportRoutes(router, ctx);
    registerSessionRoutes(router, ctx);
    registerAttendanceRoutes(router, ctx);
    registerStatsRoutes(router, ctx);
    registerDeviceRoutes(router, ctx);
  }
  registerPublicRoutes(router, ctx);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const pathname = url.pathname;
      const secure = isSecureRequest(req);
      const lang = resolveLang(req, res, url, secure);
      req.lang = lang;

      if (!publicOnly && req.method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, await healthSnapshot(db, config));
      }

      if (!publicOnly) {
        const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/');
        const isLoginPath = pathname === '/admin/login';
        if (isAdminPath && !isLoginPath) {
          const admin = await currentAdmin(req, db, secret);
          if (!admin) return redirect(res, '/admin/login');
          req.admin = admin;
        }
      }

      const match = router.match(req.method, pathname);
      if (match) {
        return await match.handler(req, res, { params: match.params, url, lang, t });
      }

      return sendJson(res, 404, { error: 'not_found' });
    } catch (err) {
      console.error('[app] unhandled error:', err);
      return sendJson(res, 500, { error: 'internal_error' });
    }
  });
}
