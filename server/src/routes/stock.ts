import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from './context.js';
import { queryStock } from '../stock/query.js';
import { reportStoreStock } from '../connectors/user-reports.js';
import { csv, optNum, bool, geoQuery } from './helpers.js';
import { STOCK_STATUSES } from '../connectors/types.js';

export function stockRoutes(app: FastifyInstance, ctx: AppContext) {
  /** Recherche de stocks : filtres (nom, catégorie, enseigne, prix, disponibilité) et tris. */
  app.get('/api/stock', async (req) => {
    const q = z
      .object({
        ...geoQuery,
        q: z.string().optional(),
        category: csv,
        retailers: csv,
        productId: z.string().optional(),
        minPrice: optNum,
        maxPrice: optNum,
        onlyAvailable: bool,
        includeOnline: bool,
        sort: z.enum(['distance', 'price', 'availability', 'recent']).optional(),
        limit: z.coerce.number().max(1000).optional(),
      })
      .parse(req.query);
    const items = queryStock(ctx.db, { ...q, radiusKm: q.radius, limit: q.limit ?? 300 });
    return { count: items.length, items };
  });

  /** Signalement de stock constaté en magasin. */
  app.post('/api/reports', async (req) => {
    const body = z
      .object({
        productId: z.string(),
        storeId: z.string(),
        status: z.enum(STOCK_STATUSES as [string, ...string[]]),
        price: z.number().positive().max(10000).nullable().optional(),
        note: z.string().max(300).nullable().optional(),
      })
      .parse(req.body);
    reportStoreStock(ctx.db, body as Parameters<typeof reportStoreStock>[1]);
    return { ok: true };
  });

  /** Historique des observations d'un produit (graphique / audit des sources). */
  app.get('/api/history/:productId', async (req) => {
    const { productId } = req.params as { productId: string };
    const rows = ctx.db
      .prepare('SELECT retailer_id, store_id, scope, status, price, source, note, checked_at FROM stock_observations WHERE product_id = ? ORDER BY checked_at DESC LIMIT 200')
      .all(productId);
    return { items: rows };
  });
}
