import type { DB } from '../db/index.js';
import { nowIso, getSetting } from '../db/index.js';
import { config } from '../config.js';
import { bboxAround, haversineKm, tileBBox, tilesForBBox, unionBBox } from '../lib/geo.js';
import { fetchStoresFromOverpass, upsertStores } from './overpass.js';
import { getRetailer } from '../retailers/index.js';
import { log } from '../lib/log.js';

export interface StoreRow {
  id: string;
  retailer_id: string;
  name: string;
  address: string | null;
  postcode: string | null;
  city: string | null;
  lat: number;
  lon: number;
  website: string | null;
  phone: string | null;
  opening_hours: string | null;
  source: string;
  is_demo: number;
  updated_at: string;
}

export interface StoreWithDistance extends StoreRow {
  distanceKm: number;
}

export interface CoverageResult {
  status: 'ok' | 'refreshed' | 'error' | 'skipped';
  message?: string;
  tilesFetched?: number;
}

const inflight = new Map<string, Promise<CoverageResult>>();

/**
 * S'assure que les magasins de la zone sont présents en base (cache par tuiles de 0,5°).
 * Les tuiles manquantes ou périmées sont récupérées en UNE seule requête Overpass.
 */
export function ensureCoverage(db: DB, lat: number, lon: number, radiusKm: number, fetchFn?: typeof fetch): Promise<CoverageResult> {
  const tiles = tilesForBBox(bboxAround(lat, lon, radiusKm));
  const ttlMs = config.storesTtlDays * 86400_000;
  const stale = tiles.filter((t) => {
    const row = db.prepare('SELECT fetched_at FROM store_coverage WHERE tile = ?').get(t) as { fetched_at: string } | undefined;
    return !row || Date.now() - Date.parse(row.fetched_at) > ttlMs;
  });
  if (stale.length === 0) return Promise.resolve({ status: 'ok' });
  const key = stale.sort().join(',');
  const existing = inflight.get(key);
  if (existing) return existing;

  const p = (async (): Promise<CoverageResult> => {
    try {
      const stores = await fetchStoresFromOverpass(unionBBox(stale.map(tileBBox)), fetchFn);
      upsertStores(db, stores);
      const now = nowIso();
      const stmt = db.prepare('INSERT INTO store_coverage(tile, fetched_at) VALUES (?, ?) ON CONFLICT(tile) DO UPDATE SET fetched_at = excluded.fetched_at');
      db.transaction(() => stale.forEach((t) => stmt.run(t, now)))();
      return { status: 'refreshed', tilesFetched: stale.length };
    } catch (e) {
      log.warn('Synchronisation OpenStreetMap impossible :', (e as Error).message);
      return { status: 'error', message: `Impossible de récupérer les magasins OpenStreetMap : ${(e as Error).message}` };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

export function storesInRadius(db: DB, lat: number, lon: number, radiusKm: number, retailerIds?: string[]): StoreWithDistance[] {
  const b = bboxAround(lat, lon, radiusKm);
  const demo = getSetting(db, 'demoMode', false);
  const rows = db
    .prepare(`SELECT * FROM stores WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ${demo ? '' : 'AND is_demo = 0'}`)
    .all(b.south, b.north, b.west, b.east) as StoreRow[];
  return rows
    .filter((s) => !retailerIds?.length || retailerIds.includes(s.retailer_id))
    .map((s) => ({ ...s, distanceKm: haversineKm(lat, lon, s.lat, s.lon) }))
    .filter((s) => s.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export function serializeStore(s: StoreRow & { distanceKm?: number }) {
  const r = getRetailer(s.retailer_id);
  return {
    id: s.id,
    retailerId: s.retailer_id,
    retailerName: r?.name ?? s.retailer_id,
    retailerColor: r?.color ?? '#64748b',
    name: s.name,
    address: [s.address, [s.postcode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null,
    lat: s.lat,
    lon: s.lon,
    website: s.website,
    phone: s.phone,
    openingHours: s.opening_hours,
    source: s.source,
    isDemo: !!s.is_demo,
    distanceKm: s.distanceKm != null ? Math.round(s.distanceKm * 10) / 10 : undefined,
  };
}

export function getStore(db: DB, id: string): StoreRow | undefined {
  return db.prepare('SELECT * FROM stores WHERE id = ?').get(id) as StoreRow | undefined;
}

export { log };
