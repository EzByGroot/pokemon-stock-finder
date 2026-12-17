import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import { config } from '../config.js';
import { RETAILERS, classifyOsmTags } from '../retailers/index.js';
import { SPECIALIST_SHOP_TYPES } from '../retailers/independent.js';
import type { BBox } from '../lib/geo.js';
import { log } from '../lib/log.js';

/**
 * Découverte des magasins physiques via OpenStreetMap (API Overpass).
 * Données ouvertes (licence ODbL), mises à jour par la communauté, couvrant toutes
 * les enseignes et les boutiques indépendantes.
 */
/**
 * Overpass utilise des expressions régulières POSIX : on simplifie les motifs JS
 * (ancrages, \\b, classes accentuées) pour un pré-filtre large. Le classement précis
 * est ensuite fait en JavaScript par classifyOsmTags().
 */
export function toOverpassRegex(re: string): string {
  return re
    .replace(/^\^/, '')
    .replace(/\$$/, '')
    .replace(/\\b/g, '')
    .replace(/\\\./g, '.')
    .replace(/\[[^\]]*\]/g, '.{1,2}')
    .replace(/"/g, '');
}

export function buildOverpassQuery(b: BBox): string {
  const bbox = `${b.south.toFixed(4)},${b.west.toFixed(4)},${b.north.toFixed(4)},${b.east.toFixed(4)}`;
  const brands = RETAILERS.filter((r) => r.osm).map((r) => toOverpassRegex(r.osm!.brand));
  const names = RETAILERS.filter((r) => r.osm?.name).map((r) => toOverpassRegex(r.osm!.name!));
  const brandRe = `^(${brands.join('|')})`;
  const nameRe = `^(${names.join('|')})`;
  const shopRe = `^(${SPECIALIST_SHOP_TYPES.join('|')})$`;
  return `[out:json][timeout:120];
(
  nwr["shop"]["brand"~"${brandRe}",i](${bbox});
  nwr["shop"]["name"~"${nameRe}",i](${bbox});
  nwr["shop"~"${shopRe}"](${bbox});
  nwr["shop"]["name"~"pok.{1,2}mon|tcg|cartes .{1,2} collectionner",i](${bbox});
);
out center tags;`;
}

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface ParsedStore {
  id: string;
  retailerId: string;
  name: string;
  address: string | null;
  postcode: string | null;
  city: string | null;
  lat: number;
  lon: number;
  website: string | null;
  phone: string | null;
  openingHours: string | null;
}

export function parseOverpass(json: { elements?: OsmElement[] }): ParsedStore[] {
  const out: ParsedStore[] = [];
  for (const el of json.elements ?? []) {
    const tags = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) continue;
    const retailerId = classifyOsmTags(tags, SPECIALIST_SHOP_TYPES);
    if (!retailerId) continue;
    const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
    out.push({
      id: `osm:${el.type}/${el.id}`,
      retailerId,
      name: tags.name ?? tags.brand ?? 'Magasin',
      address: street || tags['addr:full'] || null,
      postcode: tags['addr:postcode'] ?? null,
      city: tags['addr:city'] ?? null,
      lat,
      lon,
      website: tags.website ?? tags['contact:website'] ?? null,
      phone: tags.phone ?? tags['contact:phone'] ?? null,
      openingHours: tags.opening_hours ?? null,
    });
  }
  return out;
}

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
