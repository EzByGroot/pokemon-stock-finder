import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from './context.js';
import { ensureCoverage, storesInRadius, serializeStore, getStore } from '../stores/service.js';
import { upsertStores } from '../stores/overpass.js';
import { randomUUID } from 'node:crypto';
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

  /** Boutique absente d'OpenStreetMap, ajoutée à la main (source « user »). */
  app.post('/api/stores', async (req) => {
    const b = z
      .object({
        name: z.string().trim().min(2).max(120),
        kind: z.enum(['tcg', 'independant']).default('tcg'),
        lat: z.number().min(-90).max(90),
        lon: z.number().min(-180).max(180),
        address: z.string().trim().max(200).nullish(),
        phone: z.string().trim().max(40).nullish(),
        website: z.string().trim().url().max(300).nullish().or(z.literal('')),
      })
      .parse(req.body);
    const id = `user:${randomUUID()}`;
    upsertStores(
      ctx.db,
      [{ id, retailerId: b.kind, name: b.name, address: b.address || null, postcode: null, city: null, lat: b.lat, lon: b.lon, website: b.website || null, phone: b.phone || null, openingHours: null }],
      'user',
    );
    return { store: serializeStore(getStore(ctx.db, id)!) };
  });

  app.delete('/api/stores/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const s = getStore(ctx.db, id);
    if (!s || s.source !== 'user') return reply.code(404).send({ error: 'Seules les boutiques ajoutées à la main peuvent être supprimées' });
    ctx.db.prepare('DELETE FROM stock_observations WHERE store_id = ?').run(id);
    ctx.db.prepare('DELETE FROM stock_current WHERE store_id = ?').run(id);
    ctx.db.prepare('DELETE FROM stores WHERE id = ?').run(id);
    return { ok: true };
  });
}
