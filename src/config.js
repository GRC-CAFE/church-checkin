import path from 'node:path';
import process from 'node:process';

const root = process.cwd();

export function loadConfig(env = process.env) {
  return {
    nodeEnv: env.NODE_ENV ?? 'development',
    port: Number(env.PORT ?? 3000),
    publicPort: Number(env.PUBLIC_PORT ?? 3001),
    dbPath: env.DB_PATH ?? path.join(root, 'data', 'church.db'),
    backupDir: env.BACKUP_DIR ?? path.join(root, 'backups'),
    publicBaseUrl: env.PUBLIC_BASE_URL ?? '',
    adminUsername: env.ADMIN_USERNAME ?? 'admin',
    adminPassword: env.ADMIN_PASSWORD ?? '',
    adminSecret: env.ADMIN_SECRET ?? '',
    secureCookies: (env.NODE_ENV ?? 'development') === 'production',
  };
}
