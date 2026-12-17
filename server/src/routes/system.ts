import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from './context.js';
import { getSetting, setSetting } from '../db/index.js';
import { listConnectors } from '../connectors/registry.js';
import { loadDemo, clearDemo } from '../demo/seed.js';
import { ensureCoverage, storesInRadius } from '../stores/service.js';
import { queryStock, summarize } from '../stock/query.js';
import { config } from '../config.js';
import { HttpError } from '../lib/http.js';

export function systemRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/health', async () => ({ ok: true }));

  /** Tableau de bord de l'accueil. */
  app.get('/api/summary', async (req) => {
    const q = z.object({ lat: z.coerce.number(), lon: z.coerce.number(), radius: z.coerce.number().min(1).max(200).default(20) }).parse(req.query);
    const coverage = await ensureCoverage(ctx.db, q.lat, q.lon, q.radius, ctx.fetchFn);
    const stores = storesInRadius(ctx.db, q.lat, q.lon, q.radius);
    const items = queryStock(ctx.db, { lat: q.lat, lon: q.lon, radiusKm: q.radius });
    const available = items.filter((i) => i.status === 'in_stock' || i.status === 'limited');
    const sums = summarize(items);
    const retailersNearby = new Map<string, number>();
    stores.forEach((s) => retailersNearby.set(s.retailer_id, (retailersNearby.get(s.retailer_id) ?? 0) + 1));
    return {
      coverage,
      storesCount: stores.length,
      retailersNearby: [...retailersNearby.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
      productsAvailable: [...sums.values()].filter((s) => s.inStock || s.limited).length,
      offersAvailable: available.length,
      storesWithStock: new Set(available.filter((a) => a.store).map((a) => a.store!.id)).size,
      latestAvailable: available.sort((a, b) => b.checkedAt.localeCompare(a.checkedAt)).slice(0, 12),
      nearestAvailable: [...available].filter((a) => a.store).sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9)).slice(0, 8),
      demoMode: getSetting(ctx.db, 'demoMode', false),
      lastCheckAt: (ctx.db.prepare('SELECT MAX(checked_at) AS t FROM stock_current').get() as { t: string | null }).t,
    };
  });

  app.get('/api/connectors', async () => {
    const runs = ctx.db.prepare('SELECT * FROM connector_runs ORDER BY id DESC LIMIT 20').all();
    const links = ctx.db.prepare('SELECT COUNT(*) AS n, SUM(enabled) AS enabled, SUM(CASE WHEN last_error IS NOT NULL THEN 1 ELSE 0 END) AS errors FROM product_links WHERE is_demo = 0').get();
    const stores = ctx.db.prepare("SELECT COUNT(*) AS n FROM stores WHERE source = 'osm'").get();
    const reports = ctx.db.prepare("SELECT COUNT(*) AS n FROM stock_observations WHERE source = 'user-report' AND is_demo = 0").get();
    const tcgdex = ctx.db.prepare("SELECT value FROM meta WHERE key = 'tcgdex_sync'").get() as { value: string } | undefined;
    return { connectors: listConnectors(), runs, stats: { links, stores, reports, tcgdexLastSync: tcgdex?.value ?? null }, config: { checkIntervalMin: config.checkIntervalMin, perHostDelaySec: config.perHostDelaySec, httpCacheTtlMin: config.httpCacheTtlMin } };
  });

  app.get('/api/settings', async () => ({
    demoMode: getSetting(ctx.db, 'demoMode', false),
    notificationsEnabled: getSetting(ctx.db, 'notificationsEnabled', true),
  }));

  app.patch('/api/settings', async (req) => {
    const b = z.object({ notificationsEnabled: z.boolean().optional(), demoMode: z.boolean().optional() }).parse(req.body);
    if (b.notificationsEnabled != null) setSetting(ctx.db, 'notificationsEnabled', b.notificationsEnabled);
    if (b.demoMode != null) setSetting(ctx.db, 'demoMode', b.demoMode);
    return { ok: true };
  });

  app.post('/api/demo', async (req) => {
    const b = z.object({ lat: z.number().optional(), lon: z.number().optional() }).parse(req.body ?? {});
    return loadDemo(ctx.db, b.lat != null && b.lon != null ? { lat: b.lat, lon: b.lon } : undefined);
  });
  app.delete('/api/demo', async () => {
    clearDemo(ctx.db);
    return { ok: true };
  });

  /** Géocodage (recherche de ville) via Nominatim / OpenStreetMap, avec cache 7 jours. */
  app.get('/api/geocode', async (req, reply) => {
    const q = z.object({ q: z.string().min(2).max(120) }).parse(req.query);
    const url = `${config.nominatimUrl}/search?format=jsonv2&limit=6&addressdetails=1&accept-language=fr&countrycodes=fr,be,ch,lu,mc&q=${encodeURIComponent(q.q)}`;
    try {
      const res = await ctx.apiHttp.get(url, { ttlMs: 7 * 86400_000 });
      const arr = JSON.parse(res.body) as { display_name: string; lat: string; lon: string; type: string }[];
      return { results: arr.map((r) => ({ label: r.display_name, lat: Number(r.lat), lon: Number(r.lon), type: r.type })) };
    } catch (e) {
      return reply.code(502).send({ error: e instanceof HttpError ? e.message : 'Géocodage indisponible' });
    }
  });

  app.get('/api/reverse', async (req, reply) => {
    const q = z.object({ lat: z.coerce.number(), lon: z.coerce.number() }).parse(req.query);
    const url = `${config.nominatimUrl}/reverse?format=jsonv2&zoom=10&accept-language=fr&lat=${q.lat.toFixed(3)}&lon=${q.lon.toFixed(3)}`;
    try {
      const res = await ctx.apiHttp.get(url, { ttlMs: 30 * 86400_000 });
      const r = JSON.parse(res.body) as { address?: Record<string, string>; display_name?: string };
      const a = r.address ?? {};
      return { label: a.city ?? a.town ?? a.village ?? a.municipality ?? r.display_name ?? null };
    } catch {
      return reply.code(502).send({ error: 'Géocodage inverse indisponible' });
    }
  });
}
