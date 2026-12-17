import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import type { Observation, StockStatus } from '../connectors/types.js';
import { stockEvents } from './events.js';

export const AVAILABLE: StockStatus[] = ['in_stock', 'limited'];

/**
 * Enregistre une observation (historique + état courant) et publie un événement
 * pour le moteur d'alertes. Renvoie le statut précédent.
 */
export function recordObservation(db: DB, obs: Observation): { previousStatus: StockStatus | null } {
  const checkedAt = obs.checkedAt ?? nowIso();
  const storeKey = obs.storeId ?? '';
  const prev = db
    .prepare('SELECT status FROM stock_current WHERE product_id = ? AND retailer_id = ? AND store_key = ? AND scope = ?')
    .get(obs.productId, obs.retailerId, storeKey, obs.scope) as { status: StockStatus } | undefined;

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO stock_observations(product_id, retailer_id, store_id, scope, status, price, currency, url, source, note, is_demo, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(obs.productId, obs.retailerId, obs.storeId, obs.scope, obs.status, obs.price ?? null, obs.currency ?? null, obs.url ?? null, obs.source, obs.note ?? null, obs.isDemo ? 1 : 0, checkedAt);
    db.prepare(
      `INSERT INTO stock_current(product_id, retailer_id, store_key, scope, store_id, status, price, currency, url, source, note, is_demo, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(product_id, retailer_id, store_key, scope) DO UPDATE SET
         store_id=excluded.store_id, status=excluded.status,
         price=COALESCE(excluded.price, stock_current.price), currency=COALESCE(excluded.currency, stock_current.currency),
         url=COALESCE(excluded.url, stock_current.url), source=excluded.source, note=excluded.note,
         is_demo=excluded.is_demo, checked_at=excluded.checked_at`,
    ).run(obs.productId, obs.retailerId, storeKey, obs.scope, obs.storeId, obs.status, obs.price ?? null, obs.currency ?? null, obs.url ?? null, obs.source, obs.note ?? null, obs.isDemo ? 1 : 0, checkedAt);
  });
  tx();

  const previousStatus = prev?.status ?? null;
  stockEvents.emit('observation', { observation: { ...obs, checkedAt }, previousStatus });
  return { previousStatus };
}
