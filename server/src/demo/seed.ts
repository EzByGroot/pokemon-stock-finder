import type { DB } from '../db/index.js';
import { setSetting } from '../db/index.js';
import { upsertStores } from '../stores/overpass.js';
import { recordObservation } from '../stock/record.js';
import type { StockStatus } from '../connectors/types.js';

/**
 * DONNÉES DE DÉMONSTRATION — FICTIVES.
 * Magasins, prix et stocks inventés pour découvrir l'interface sans connexion aux sources.
 * Tout est marqué is_demo = 1, préfixé « [DÉMO] », affiché avec un badge DÉMO,
 * masqué dès que le mode démo est désactivé, et supprimable d'un clic.
 */
const DEMO_STORES: [retailerId: string, label: string, dLat: number, dLon: number][] = [
  ['micromania', 'Micromania-Zing', 0.012, 0.018],
  ['fnac', 'Fnac', -0.02, 0.01],
  ['cultura', 'Cultura', 0.06, -0.08],
  ['carrefour', 'Carrefour', -0.07, -0.05],
  ['leclerc', 'E.Leclerc', 0.11, 0.09],
  ['auchan', 'Auchan', -0.13, 0.12],
  ['smyths', 'Smyths Toys', 0.2, -0.15],
  ['joueclub', 'JouéClub', 0.03, 0.05],
  ['kingjouet', 'King Jouet', -0.04, -0.12],
  ['independant', 'Boutique TCG', 0.005, -0.03],
  ['intermarche', 'Intermarché', 0.35, 0.3],
  ['boulanger', 'Boulanger', -0.3, -0.25],
];

const STATUSES: StockStatus[] = ['in_stock', 'limited', 'out_of_stock', 'unknown'];

function pseudoRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

export function loadDemo(db: DB, center = { lat: 48.8566, lon: 2.3522 }) {
  clearDemo(db);
  upsertStores(
    db,
    DEMO_STORES.map(([retailerId, label, dLat, dLon], i) => ({
      id: `demo:${retailerId}:${i}`,
      retailerId,
      name: `[DÉMO] ${label}`,
      address: 'Adresse fictive (démonstration)',
      postcode: null,
      city: null,
      lat: center.lat + dLat,
      lon: center.lon + dLon,
      website: null,
      phone: null,
      openingHours: null,
    })),
    'demo',
    true,
  );
  const products = db.prepare("SELECT id, category FROM products WHERE source = 'catalog' ORDER BY release_date DESC LIMIT 14").all() as { id: string; category: string }[];
  const basePrice: Record<string, number> = { etb: 54.99, display: 179.99, booster: 5.99, bundle: 34.99, premium: 69.99, upc: 129.99, collection: 39.99, coffret: 29.99, pokebox: 24.99 };
  const rnd = pseudoRandom(42);
  const now = Date.now();
  DEMO_STORES.forEach(([retailerId], i) => {
    for (const p of products) {
      if (rnd() < 0.45) continue;
      const status = STATUSES[Math.floor(rnd() * STATUSES.length)];
      recordObservation(db, {
        productId: p.id,
        retailerId,
        storeId: `demo:${retailerId}:${i}`,
        scope: 'store',
        status,
        price: status === 'unknown' ? null : Math.round((basePrice[p.category] ?? 30) * (0.95 + rnd() * 0.2) * 100) / 100,
        currency: 'EUR',
        source: 'demo',
        note: 'Donnée fictive de démonstration',
        isDemo: true,
        checkedAt: new Date(now - Math.floor(rnd() * 36) * 3600_000).toISOString(),
      });
    }
  });
  setSetting(db, 'demoMode', true);
  return { stores: DEMO_STORES.length, products: products.length };
}

export function clearDemo(db: DB) {
  db.transaction(() => {
    db.prepare('DELETE FROM stock_current WHERE is_demo = 1').run();
    db.prepare('DELETE FROM stock_observations WHERE is_demo = 1').run();
    db.prepare('DELETE FROM notifications WHERE is_demo = 1').run();
    db.prepare('DELETE FROM product_links WHERE is_demo = 1').run();
    db.prepare('DELETE FROM products WHERE is_demo = 1').run();
    db.prepare('DELETE FROM stores WHERE is_demo = 1').run();
  })();
  setSetting(db, 'demoMode', false);
}
