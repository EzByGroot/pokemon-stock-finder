import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from './context.js';
import { ensureCoverage, storesInRadius, serializeStore, getStore } from '../stores/service.js';
import { queryStock } from '../stock/query.js';
import { csv, bool } from './helpers.js';

export function storeRoutes(app: FastifyInstance, ctx: AppContext) {
  /** Magasins autour d'un point, avec leur résumé de stock. */
  app.get('/api/stores', async (req) => {
    const q = z
      .object({ lat: z.coerce.number(), lon: z.coerce.number(), radius: z.coerce.number().min(1).max(200).default(20), retailers: csv, refresh: bool })
      .parse(req.query);
    const coverage = await ensureCoverage(ctx.db, q.lat, q.lon, q.radius, ctx.fetchFn);
    const stores = storesInRadius(ctx.db, q.lat, q.lon, q.radius, q.retailers);
    const stock = queryStock(ctx.db, { lat: q.lat, lon: q.lon, radiusKm: q.radius, includeOnline: false, retailers: q.retailers });
    const byStore = new Map<string, { inStock: number; limited: number; outOfStock: number; unknown: number; lastCheckedAt: string | null }>();
    for (const it of stock) {
      const s = byStore.get(it.store!.id) ?? { inStock: 0, limited: 0, outOfStock: 0, unknown: 0, lastCheckedAt: null };
      if (it.status === 'in_stock') s.inStock++;
      else if (it.status === 'limited') s.limited++;
      else if (it.status === 'out_of_stock') s.outOfStock++;
      else s.unknown++;
      if (!s.lastCheckedAt || it.checkedAt > s.lastCheckedAt) s.lastCheckedAt = it.checkedAt;
      byStore.set(it.store!.id, s);
    }
    return {
      coverage,
      count: stores.length,
      stores: stores.slice(0, 1500).map((s) => ({ ...serializeStore(s), stock: byStore.get(s.id) ?? null })),
    };
  });

  app.get('/api/stores/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = z.object({ lat: z.coerce.number().optional(), lon: z.coerce.number().optional() }).parse(req.query);
    const s = getStore(ctx.db, id);
    if (!s) return reply.code(404).send({ error: 'Magasin introuvable' });
    const items = queryStock(ctx.db, { storeId: id, lat: q.lat, lon: q.lon, sort: 'availability' });
    return { store: serializeStore(s), items };
  });
}
