import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from './context.js';
import { serializeRule, type AlertRuleRow } from '../alerts/service.js';
import { initPush, saveSubscription, removeSubscription, sendPushToAll } from '../alerts/push.js';
import { getProduct } from '../catalog/products.js';
import { getSetting, nowIso } from '../db/index.js';
import { getRetailer } from '../retailers/index.js';

export function alertRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/alerts', async () => {
    const rows = ctx.db
      .prepare('SELECT r.*, p.name AS product_name, p.image_url AS product_image FROM alert_rules r JOIN products p ON p.id = r.product_id ORDER BY r.created_at DESC')
      .all() as (AlertRuleRow & { product_name: string; product_image: string | null })[];
    return { rules: rows.map(serializeRule) };
  });

  const ruleBody = z.object({
    productId: z.string(),
    retailerIds: z.array(z.string()).default([]),
    maxDistanceKm: z.number().min(1).max(200),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    includeOnline: z.boolean().default(true),
    enabled: z.boolean().default(true),
  });

  app.post('/api/alerts', async (req, reply) => {
    const b = ruleBody.parse(req.body);
    if (!getProduct(ctx.db, b.productId)) return reply.code(404).send({ error: 'Produit introuvable' });
    const r = ctx.db
      .prepare('INSERT INTO alert_rules(product_id, retailer_ids, max_distance_km, lat, lon, include_online, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(b.productId, JSON.stringify(b.retailerIds), b.maxDistanceKm, b.lat, b.lon, b.includeOnline ? 1 : 0, b.enabled ? 1 : 0, nowIso());
    // Suivre un produit l'ajoute aussi aux favoris.
    ctx.db.prepare('INSERT OR IGNORE INTO favorites(product_id, created_at) VALUES (?, ?)').run(b.productId, nowIso());
    return { id: Number(r.lastInsertRowid) };
  });

  app.patch('/api/alerts/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = ruleBody.partial().parse(req.body);
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (b.retailerIds) (sets.push('retailer_ids = ?'), vals.push(JSON.stringify(b.retailerIds)));
    if (b.maxDistanceKm != null) (sets.push('max_distance_km = ?'), vals.push(b.maxDistanceKm));
    if (b.lat != null) (sets.push('lat = ?'), vals.push(b.lat));
    if (b.lon != null) (sets.push('lon = ?'), vals.push(b.lon));
    if (b.includeOnline != null) (sets.push('include_online = ?'), vals.push(b.includeOnline ? 1 : 0));
    if (b.enabled != null) (sets.push('enabled = ?'), vals.push(b.enabled ? 1 : 0));
    if (sets.length) ctx.db.prepare(`UPDATE alert_rules SET ${sets.join(', ')} WHERE id = ?`).run(...vals, Number(id));
    return { ok: true };
  });

  app.delete('/api/alerts/:id', async (req) => {
    const { id } = req.params as { id: string };
    ctx.db.prepare('DELETE FROM alert_rules WHERE id = ?').run(Number(id));
    return { ok: true };
  });

  app.get('/api/notifications', async () => {
    const demo = getSetting(ctx.db, 'demoMode', false);
    const rows = ctx.db
      .prepare(
        `SELECT n.*, p.image_url AS product_image, s.name AS store_name FROM notifications n
         LEFT JOIN products p ON p.id = n.product_id LEFT JOIN stores s ON s.id = n.store_id
         ${demo ? '' : 'WHERE n.is_demo = 0'} ORDER BY n.created_at DESC LIMIT 200`,
      )
      .all() as Record<string, unknown>[];
    return {
      unread: rows.filter((r) => !r.read_at).length,
      items: rows.map((r) => ({
        id: r.id,
        ruleId: r.rule_id,
        productId: r.product_id,
        productImage: r.product_image,
        retailerId: r.retailer_id,
        retailerName: getRetailer(String(r.retailer_id))?.name ?? r.retailer_id,
        storeId: r.store_id,
        storeName: r.store_name,
        status: r.status,
        price: r.price,
        url: r.url,
        title: r.title,
        body: r.body,
        distanceKm: r.distance_km,
        isDemo: !!r.is_demo,
        createdAt: r.created_at,
        readAt: r.read_at,
      })),
    };
  });

  app.post('/api/notifications/read', async (req) => {
    const b = z.object({ ids: z.array(z.number()).optional() }).parse(req.body ?? {});
    if (b.ids?.length) ctx.db.prepare(`UPDATE notifications SET read_at = ? WHERE id IN (${b.ids.map(() => '?').join(',')})`).run(nowIso(), ...b.ids);
    else ctx.db.prepare('UPDATE notifications SET read_at = ? WHERE read_at IS NULL').run(nowIso());
    return { ok: true };
  });

  app.delete('/api/notifications', async () => {
    ctx.db.prepare('DELETE FROM notifications').run();
    return { ok: true };
  });

  // Web Push
  app.get('/api/push/public-key', async () => initPush());
  app.post('/api/push/subscribe', async (req) => {
    const sub = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string(), auth: z.string() }) }).passthrough().parse(req.body);
    saveSubscription(ctx.db, sub as never);
    return { ok: true };
  });
  app.post('/api/push/unsubscribe', async (req) => {
    const b = z.object({ endpoint: z.string() }).parse(req.body);
    removeSubscription(ctx.db, b.endpoint);
    return { ok: true };
  });
  app.post('/api/push/test', async () =>
    sendPushToAll(ctx.db, { title: 'Pokémon Stock Finder', body: 'Les notifications fonctionnent ✅', url: '/alertes', tag: 'test' }),
  );
}
