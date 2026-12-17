import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import type { PoliteHttp } from '../lib/http.js';
import { runDueProductLinks } from '../connectors/product-page.js';
import { syncSetsFromTcgdex } from '../catalog/tcgdex.js';
import { RETAILERS } from '../retailers/index.js';
import { storesInRadius } from '../stores/service.js';
import { recordObservation } from '../stock/record.js';
import { log } from '../lib/log.js';
import { config } from '../config.js';

/** Exécute les connecteurs de stock en magasin pour les produits suivis (alertes actives). */
export async function runStoreConnectors(db: DB, http: PoliteHttp) {
  const withConnector = RETAILERS.filter((r) => r.storeStockConnector);
  if (!withConnector.length) return { checked: 0 };
  const rules = db
    .prepare('SELECT r.*, p.name, p.ean FROM alert_rules r JOIN products p ON p.id = r.product_id WHERE r.enabled = 1')
    .all() as { product_id: string; lat: number; lon: number; max_distance_km: number; name: string; ean: string | null }[];
  let checked = 0;
  for (const retailer of withConnector) {
    for (const rule of rules) {
      const stores = storesInRadius(db, rule.lat, rule.lon, rule.max_distance_km, [retailer.id]).filter((s) => !s.is_demo);
      if (!stores.length) continue;
      try {
        const obs = await retailer.storeStockConnector!.check({ db, http }, { id: rule.product_id, name: rule.name, ean: rule.ean }, stores.map((s) => ({ id: s.id, retailerId: s.retailer_id, lat: s.lat, lon: s.lon, name: s.name })));
        obs.forEach((o) => recordObservation(db, o));
        checked += obs.length;
      } catch (e) {
        log.warn(`Connecteur ${retailer.storeStockConnector!.id} :`, (e as Error).message);
      }
    }
  }
  return { checked };
}

export function startScheduler(db: DB, http: PoliteHttp) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDueProductLinks(db, http);
      await runStoreConnectors(db, http);
      db.prepare('DELETE FROM http_cache WHERE expires_at < ?').run(Date.now() - 86400_000);
    } catch (e) {
      log.error('Planificateur :', e);
    } finally {
      running = false;
    }
  };
  const syncSets = () =>
    syncSetsFromTcgdex(db)
      .then(() => db.prepare("INSERT INTO meta(key, value) VALUES ('tcgdex_sync', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(nowIso()))
      .catch((e) => log.warn('TCGdex indisponible :', (e as Error).message));
  setTimeout(tick, 5_000);
  setTimeout(syncSets, 3_000);
  const t1 = setInterval(tick, 60_000); // vérifie chaque minute s'il y a des liens « dus » (intervalle par lien : CHECK_INTERVAL_MIN)
  const t2 = setInterval(syncSets, 24 * 3600_000);
  log.info(`Planificateur démarré (vérification des pages produits toutes les ${config.checkIntervalMin} min)`);
  return () => {
    clearInterval(t1);
    clearInterval(t2);
  };
}
