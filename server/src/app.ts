import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import { ZodError } from 'zod';
import type { DB } from './db/index.js';
import { PoliteHttp } from './lib/http.js';
import { seedCatalog } from './catalog/seed.js';
import { startAlertEngine } from './alerts/service.js';
import type { AppContext } from './routes/context.js';
import { storeRoutes } from './routes/stores.js';
import { stockRoutes } from './routes/stock.js';
import { productRoutes } from './routes/products.js';
import { alertRoutes } from './routes/alerts.js';
import { systemRoutes } from './routes/system.js';
import { config } from './config.js';

export async function buildApp(db: DB, opts: { fetchFn?: typeof fetch; http?: PoliteHttp; apiHttp?: PoliteHttp; logger?: boolean } = {}) {
  seedCatalog(db);
  const ctx: AppContext = {
    db,
    http: opts.http ?? new PoliteHttp(db, { fetchFn: opts.fetchFn }),
    apiHttp: opts.apiHttp ?? new PoliteHttp(db, { fetchFn: opts.fetchFn, perHostDelayMs: 1100, respectRobots: false }),
    fetchFn: opts.fetchFn,
  };
  const stopAlerts = startAlertEngine(db);

  const app = Fastify({ logger: opts.logger ?? false });
  app.addHook('onClose', async () => stopAlerts());

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'Paramètres invalides', details: err.issues });
    app.log.error(err);
    return reply.code(err.statusCode ?? 500).send({ error: err.message });
  });

  storeRoutes(app, ctx);
  stockRoutes(app, ctx);
  productRoutes(app, ctx);
  alertRoutes(app, ctx);
  systemRoutes(app, ctx);

  // Frontend compilé (production) : servi par le même serveur.
  if (fs.existsSync(config.webDist)) {
    await app.register(fastifyStatic, { root: config.webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Route inconnue' });
      return reply.sendFile('index.html');
    });
  }
  return { app, ctx };
}
