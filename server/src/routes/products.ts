import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from './context.js';
import { listProductRows, getProduct, serializeProduct, createProduct, addProductLink, serializeLink } from '../catalog/products.js';
import { queryStock, summarize, type ProductSummary } from '../stock/query.js';
import { CATEGORIES, CATEGORY_IDS } from '../catalog/categories.js';
import { checkProductLink, type LinkRow } from '../connectors/product-page.js';
import { csv, bool, geoQuery, optNum } from './helpers.js';
import { RETAILERS } from '../retailers/index.js';
import { getSetting } from '../db/index.js';

export function productRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/categories', async () => CATEGORIES);

  app.get('/api/sets', async () =>
    ctx.db.prepare('SELECT id, name, serie, release_date AS releaseDate, logo_url AS logoUrl FROM sets ORDER BY COALESCE(release_date, updated_at) DESC, id DESC').all(),
  );

  app.get('/api/retailers', async () =>
    RETAILERS.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      website: r.website ?? null,
      physicalStores: r.physicalStores,
      stock: r.stock,
      hasStoreConnector: !!r.storeStockConnector,
      searchUrl: r.searchUrl ? r.searchUrl('Pokémon') : null,
      pokemonUrl: r.pokemonUrl ?? null,
    })),
  );

  /** Catalogue avec résumé de disponibilité autour de la position. */
  app.get('/api/products', async (req) => {
    const q = z
      .object({ ...geoQuery, q: z.string().optional(), category: csv, retailers: csv, minPrice: optNum, maxPrice: optNum, onlyAvailable: bool, sort: z.string().optional() })
      .parse(req.query);
    const rows = listProductRows(ctx.db, { q: q.q, category: q.category });
    const items = queryStock(ctx.db, { lat: q.lat, lon: q.lon, radiusKm: q.radius, retailers: q.retailers });
    const summaries = summarize(items);
    const favs = new Set((ctx.db.prepare('SELECT product_id FROM favorites').all() as { product_id: string }[]).map((f) => f.product_id));
    let products = rows.map((p) => serializeProduct(p, { summary: (summaries.get(p.id) ?? null) as ProductSummary | null, favorite: favs.has(p.id) }));
    products = products.filter((p) => {
      const s = p.summary;
      if (q.onlyAvailable && !(s && (s.inStock || s.limited))) return false;
      if (q.minPrice != null && !(s?.minPrice != null && s.minPrice >= q.minPrice)) return false;
      if (q.maxPrice != null && !(s?.minPrice != null && s.minPrice <= q.maxPrice)) return false;
      return true;
    });
    const rank = { in_stock: 0, limited: 1, out_of_stock: 2, unknown: 3 } as const;
    if (q.sort === 'price') products.sort((a, b) => (a.summary?.minPrice ?? 1e9) - (b.summary?.minPrice ?? 1e9));
    else if (q.sort === 'availability') products.sort((a, b) => rank[a.summary?.best ?? 'unknown'] - rank[b.summary?.best ?? 'unknown']);
    else if (q.sort === 'distance') products.sort((a, b) => (a.summary?.nearestKm ?? 1e9) - (b.summary?.nearestKm ?? 1e9));
    return { count: products.length, products };
  });

  app.get('/api/products/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = z.object({ ...geoQuery }).parse(req.query);
    const p = getProduct(ctx.db, id);
    if (!p) return reply.code(404).send({ error: 'Produit introuvable' });
    const items = queryStock(ctx.db, { productId: id, lat: q.lat, lon: q.lon, radiusKm: q.radius, sort: 'distance' });
    const demo = getSetting(ctx.db, 'demoMode', false);
    const links = ctx.db.prepare(`SELECT * FROM product_links WHERE product_id = ? ${demo ? '' : 'AND is_demo = 0'} ORDER BY id`).all(id) as LinkRow[];
    const favorite = !!ctx.db.prepare('SELECT 1 FROM favorites WHERE product_id = ?').get(id);
    return {
      product: serializeProduct(p, { favorite }),
      items,
      summary: summarize(items).get(id) ?? null,
      links: links.map(serializeLink),
    };
  });

  app.post('/api/products', async (req) => {
    const body = z
      .object({
        name: z.string().min(3).max(200),
        category: z.enum(CATEGORY_IDS as [string, ...string[]]).optional(),
        setId: z.string().nullable().optional(),
        imageUrl: z.string().url().nullable().optional(),
        ean: z.string().max(20).nullable().optional(),
      })
      .parse(req.body);
    return { product: serializeProduct(createProduct(ctx.db, body)) };
  });

  app.delete('/api/products/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = getProduct(ctx.db, id);
    if (!p) return reply.code(404).send({ error: 'Produit introuvable' });
    if (p.source === 'catalog') return reply.code(400).send({ error: 'Les produits du catalogue de base ne peuvent pas être supprimés' });
    ctx.db.prepare('DELETE FROM products WHERE id = ?').run(id);
    return { ok: true };
  });

  /** Ajoute une page produit à surveiller (vérifiée immédiatement puis périodiquement). */
  app.post('/api/links', async (req, reply) => {
    const body = z.object({ url: z.string().url(), productId: z.string().optional() }).parse(req.body);
    if (!/^https?:/i.test(body.url)) return reply.code(400).send({ error: 'URL invalide' });
    try {
      const { link, created, check } = await addProductLink(ctx.db, ctx.http, body);
      const fresh = ctx.db.prepare('SELECT * FROM product_links WHERE id = ?').get(link.id) as LinkRow;
      return { link: serializeLink(fresh), created, check: { ok: check.ok, status: check.status, error: check.error, method: check.parsed?.method, price: check.parsed?.price } };
    } catch (e) {
      return reply.code(422).send({ error: (e as Error).message });
    }
  });

  app.post('/api/links/:id/check', async (req, reply) => {
    const { id } = req.params as { id: string };
    const link = ctx.db.prepare('SELECT * FROM product_links WHERE id = ?').get(Number(id)) as LinkRow | undefined;
    if (!link) return reply.code(404).send({ error: 'Lien introuvable' });
    if (link.is_demo) return reply.code(400).send({ error: 'Lien de démonstration' });
    const check = await checkProductLink(ctx.db, ctx.http, link, { bypassCache: false });
    const fresh = ctx.db.prepare('SELECT * FROM product_links WHERE id = ?').get(link.id) as LinkRow;
    return { link: serializeLink(fresh), check: { ok: check.ok, status: check.status, error: check.error, fromCache: check.fromCache } };
  });

  app.patch('/api/links/:id', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ enabled: z.boolean() }).parse(req.body);
    ctx.db.prepare('UPDATE product_links SET enabled = ? WHERE id = ?').run(body.enabled ? 1 : 0, Number(id));
    return { ok: true };
  });

  app.delete('/api/links/:id', async (req) => {
    const { id } = req.params as { id: string };
    const link = ctx.db.prepare('SELECT * FROM product_links WHERE id = ?').get(Number(id)) as LinkRow | undefined;
    if (link) {
      ctx.db.prepare("DELETE FROM stock_current WHERE product_id = ? AND retailer_id = ? AND scope = 'online' AND url = ?").run(link.product_id, link.retailer_id, link.url);
      ctx.db.prepare('DELETE FROM product_links WHERE id = ?').run(link.id);
    }
    return { ok: true };
  });

  // Favoris
  app.get('/api/favorites', async () => ({
    productIds: (ctx.db.prepare('SELECT product_id FROM favorites ORDER BY created_at DESC').all() as { product_id: string }[]).map((r) => r.product_id),
  }));
  app.put('/api/favorites/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!getProduct(ctx.db, id)) return reply.code(404).send({ error: 'Produit introuvable' });
    ctx.db.prepare('INSERT OR IGNORE INTO favorites(product_id, created_at) VALUES (?, ?)').run(id, new Date().toISOString());
    return { ok: true };
  });
  app.delete('/api/favorites/:id', async (req) => {
    const { id } = req.params as { id: string };
    ctx.db.prepare('DELETE FROM favorites WHERE product_id = ?').run(id);
    return { ok: true };
  });
}
