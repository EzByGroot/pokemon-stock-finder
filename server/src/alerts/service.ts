import type { DB } from '../db/index.js';
import { nowIso, getSetting } from '../db/index.js';
import { stockEvents, type ObservationEvent } from '../stock/events.js';
import { AVAILABLE } from '../stock/record.js';
import { haversineKm } from '../lib/geo.js';
import { retailerName } from '../retailers/index.js';
import { getStore } from '../stores/service.js';
import { sendPushToAll } from './push.js';
import type { StockStatus } from '../connectors/types.js';
import { log } from '../lib/log.js';

export interface AlertRuleRow {
  id: number;
  product_id: string;
  retailer_ids: string;
  max_distance_km: number;
  lat: number;
  lon: number;
  include_online: number;
  enabled: number;
  created_at: string;
}

export function serializeRule(r: AlertRuleRow & { product_name?: string; product_image?: string | null }) {
  return {
    id: r.id,
    productId: r.product_id,
    productName: r.product_name,
    productImage: r.product_image,
    retailerIds: JSON.parse(r.retailer_ids) as string[],
    maxDistanceKm: r.max_distance_km,
    lat: r.lat,
    lon: r.lon,
    includeOnline: !!r.include_online,
    enabled: !!r.enabled,
    createdAt: r.created_at,
  };
}

/**
 * Dernier statut « significatif » (≠ inconnu) avant l'observation courante.
 * Évite les fausses alertes quand un site est temporairement injoignable
 * (en stock → inconnu → en stock ne doit pas notifier deux fois).
 */
function lastKnownStatusBefore(db: DB, ev: ObservationEvent): StockStatus | null {
  const o = ev.observation;
  const row = db
    .prepare(
      `SELECT status FROM stock_observations
       WHERE product_id = ? AND retailer_id = ? AND IFNULL(store_id, '') = ? AND scope = ? AND status != 'unknown' AND checked_at < ?
       ORDER BY checked_at DESC, id DESC LIMIT 1`,
    )
    .get(o.productId, o.retailerId, o.storeId ?? '', o.scope, o.checkedAt) as { status: StockStatus } | undefined;
  return row?.status ?? null;
}

/** Évalue les règles d'alerte pour une nouvelle observation ; crée les notifications. */
export function evaluateObservation(db: DB, ev: ObservationEvent) {
  const o = ev.observation;
  if (!AVAILABLE.includes(o.status)) return [];
  const prev = lastKnownStatusBefore(db, ev);
  if (prev && AVAILABLE.includes(prev)) return []; // était déjà disponible : pas un retour en stock
  if (o.isDemo && !getSetting(db, 'demoMode', false)) return [];

  const rules = db.prepare('SELECT * FROM alert_rules WHERE product_id = ? AND enabled = 1').all(o.productId) as AlertRuleRow[];
  if (!rules.length) return [];
  const product = db.prepare('SELECT name FROM products WHERE id = ?').get(o.productId) as { name: string } | undefined;
  const store = o.storeId ? getStore(db, o.storeId) : undefined;
  const created: number[] = [];

  for (const rule of rules) {
    const retailers = JSON.parse(rule.retailer_ids) as string[];
    if (retailers.length && !retailers.includes(o.retailerId)) continue;
    let distanceKm: number | null = null;
    if (o.scope === 'store') {
      if (!store) continue;
      distanceKm = haversineKm(rule.lat, rule.lon, store.lat, store.lon);
      if (distanceKm > rule.max_distance_km) continue;
    } else if (!rule.include_online) continue;

    const where = o.scope === 'store' ? `${store!.name} (${distanceKm!.toFixed(1).replace('.', ',')} km)` : `${retailerName(o.retailerId)} — en ligne`;
    const statusTxt = o.status === 'limited' ? 'Stock limité' : 'En stock';
    const title = `${o.isDemo ? '[DÉMO] ' : ''}${statusTxt} : ${product?.name ?? o.productId}`;
    const body = `${where}${o.price != null ? ` · ${o.price.toFixed(2).replace('.', ',')} €` : ''}`;
    const res = db
      .prepare(
        `INSERT INTO notifications(rule_id, product_id, retailer_id, store_id, status, price, url, title, body, distance_km, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(rule.id, o.productId, o.retailerId, o.storeId, o.status, o.price ?? null, o.url ?? null, title, body, distanceKm, o.isDemo ? 1 : 0, nowIso());
    created.push(Number(res.lastInsertRowid));
    if (getSetting(db, 'notificationsEnabled', true)) {
      sendPushToAll(db, { title, body, url: `/produit/${encodeURIComponent(o.productId)}`, tag: `${o.productId}:${o.retailerId}:${o.storeId ?? 'web'}` }).catch((e) =>
        log.warn('Push :', e),
      );
    }
  }
  return created;
}

export function startAlertEngine(db: DB) {
  const handler = (ev: ObservationEvent) => {
    try {
      evaluateObservation(db, ev);
    } catch (e) {
      log.error('Évaluation des alertes :', e);
    }
  };
  stockEvents.on('observation', handler);
  return () => stockEvents.off('observation', handler);
}
