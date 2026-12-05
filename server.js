import { createApp } from './src/app.js';
import { startBackupScheduler } from './src/backup.js';
import { loadConfig } from './src/config.js';
import { migrate, openDb } from './src/db.js';

const config = loadConfig();
const db = openDb(config.dbPath);

await migrate(db);

const app = await createApp({ db, config });
const server = app.listen(config.port, () => {
  console.log(`church-checkin (admin + public) http://localhost:${config.port}`);
  console.log(`turso db connected`);
});

const publicApp = await createApp({ db, config, publicOnly: true });
const publicServer = publicApp.listen(config.publicPort, () => {
  console.log(`church-checkin (public only) http://localhost:${config.publicPort}`);
});

startBackupScheduler(db, config);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    let pending = 2;
    const done = () => {
      pending -= 1;
      if (pending > 0) return;
      try {
        if (typeof db.close === 'function') db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    };
    server.close(done);
    publicServer.close(done);
  });
}
