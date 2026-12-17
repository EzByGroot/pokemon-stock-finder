import { openDb } from './db/index.js';
import { buildApp } from './app.js';
import { startScheduler } from './jobs/scheduler.js';
import { initPush } from './alerts/push.js';
import { config } from './config.js';
import { log } from './lib/log.js';

const db = openDb();
initPush();
const { app, ctx } = await buildApp(db);
if (!config.disableScheduler) startScheduler(db, ctx.http);

await app.listen({ port: config.port, host: config.host });
log.info(`Pokémon Stock Finder API : http://localhost:${config.port}`);

const shutdown = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
