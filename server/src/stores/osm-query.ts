import { RETAILERS, classifyOsmTags } from '../retailers/index.js';
import { SPECIALIST_SHOP_TYPES } from '../retailers/independent.js';
import { TCG_OVERPASS_NAME_RE, TCG_SHOP_TYPES } from '../retailers/tcg.js';
import type { BBox } from '../lib/geo.js';

/**
 * Partie « pure » de la découverte des magasins OpenStreetMap (sans Node.js) :
 * utilisée par le serveur ET directement par le navigateur dans la version autonome.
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

export function buildOverpassQuery(b: BBox, timeoutSec = 120): string {
  const bbox = `${b.south.toFixed(4)},${b.west.toFixed(4)},${b.north.toFixed(4)},${b.east.toFixed(4)}`;
  const brands = RETAILERS.filter((r) => r.osm).map((r) => toOverpassRegex(r.osm!.brand));
  const names = RETAILERS.filter((r) => r.osm?.name).map((r) => toOverpassRegex(r.osm!.name!));
  const brandRe = `^(${brands.join('|')})`;
  const nameRe = `^(${names.join('|')})`;
  const shopRe = `^(${[...new Set([...TCG_SHOP_TYPES, ...SPECIALIST_SHOP_TYPES])].join('|')})$`;
  return `[out:json][timeout:${timeoutSec}];
(
  nwr["shop"]["brand"~"${brandRe}",i](${bbox});
  nwr["shop"]["name"~"${nameRe}",i](${bbox});
  nwr["shop"~"${shopRe}"](${bbox});
  nwr["shop"]["name"~"${TCG_OVERPASS_NAME_RE}",i](${bbox});
  nwr["shop"]["description"~"${TCG_OVERPASS_NAME_RE}",i](${bbox});
  nwr["shop"]["games"~"card|tcg|ccg",i](${bbox});
  nwr["shop"]["collector"~"card|tcg|ccg",i](${bbox});
);
out center tags;`;
}

export interface OsmElement {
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

