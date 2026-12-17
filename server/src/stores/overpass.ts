import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import { config } from '../config.js';
import type { BBox } from '../lib/geo.js';
import { log } from '../lib/log.js';

/**
 * Découverte des magasins physiques via OpenStreetMap (API Overpass).
 * Données ouvertes (licence ODbL), mises à jour par la communauté, couvrant toutes
 * les enseignes et les boutiques indépendantes.
 */
export { buildOverpassQuery, parseOverpass, toOverpassRegex, type ParsedStore } from './osm-query.js';
import { buildOverpassQuery, parseOverpass, type ParsedStore, type OsmElement } from './osm-query.js';

export function upsertStores(db: DB, stores: ParsedStore[], source = 'osm', isDemo = false) {
  const stmt = db.prepare(
    `INSERT INTO stores(id, retailer_id, name, address, postcode, city, lat, lon, website, phone, opening_hours, source, is_demo, updated_at)
     VALUES (@id, @retailerId, @name, @address, @postcode, @city, @lat, @lon, @website, @phone, @openingHours, @source, @isDemo, @updatedAt)
     ON CONFLICT(id) DO UPDATE SET retailer_id=excluded.retailer_id, name=excluded.name, address=excluded.address,
       postcode=excluded.postcode, city=excluded.city, lat=excluded.lat, lon=excluded.lon, website=excluded.website,
       phone=excluded.phone, opening_hours=excluded.opening_hours, updated_at=excluded.updated_at`,
  );
  const now = nowIso();
  db.transaction(() => {
    for (const s of stores) stmt.run({ ...s, source, isDemo: isDemo ? 1 : 0, updatedAt: now });
  })();
}

export async function fetchStoresFromOverpass(b: BBox, fetchFn: typeof fetch = fetch): Promise<ParsedStore[]> {
  const query = buildOverpassQuery(b);
  const res = await fetchFn(config.overpassUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': config.userAgent },
    body: 'data=' + encodeURIComponent(query),
    signal: AbortSignal.timeout(150_000),
  });
  if (!res.ok) throw new Error(`Overpass a répondu HTTP ${res.status}`);
  const json = (await res.json()) as { elements?: OsmElement[] };
  const stores = parseOverpass(json);
  log.info(`Overpass : ${stores.length} magasins pertinents sur ${json.elements?.length ?? 0} éléments`);
  return stores;
}
