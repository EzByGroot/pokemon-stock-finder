import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { log } from './lib/log.js';
import type { BBox } from './lib/geo.js';
import { buildOverpassQuery, parseOverpass, type OsmElement, type ParsedStore } from './stores/osm-query.js';

/**
 * Magasins de France pré-calculés pour la version GitHub Pages.
 *
 * Interroger OpenStreetMap (Overpass) depuis chaque téléphone est lent et peu fiable
 * (serveurs publics saturés, réseau mobile). GitHub Actions récupère donc les magasins
 * de toute la France par grandes zones, au plus une fois par jour et par zone, et les
 * publie en petits fichiers statiques (un par carré de 1° ≈ 110 × 80 km).
 * Le téléphone charge ces fichiers instantanément depuis le site lui-même.
 * Hors de ces zones, l'application interroge toujours Overpass directement.
 */

/** Grandes zones interrogées (sud, ouest, nord, est en degrés entiers). */
export const ZONES: { id: string; box: [number, number, number, number] }[] = [
  // France métropolitaine (Corse comprise) : grille de 3° × 4°.
  ...[41, 44, 47, 50].flatMap((s) =>
    [-6, -2, 2, 6].map((w) => ({ id: `${s}_${w}`, box: [s, w, Math.min(s + 3, 52), w + 4] as [number, number, number, number] })),
  ),
  // Outre-mer.
  { id: 'antilles', box: [14, -62, 17, -60] },
  { id: 'guyane', box: [2, -55, 6, -51] },
  { id: 'reunion', box: [-22, 55, -20, 56] },
  { id: 'mayotte', box: [-14, 44, -12, 46] },
];

export const REFRESH_MS = 20 * 3600_000; // une zone est redemandée au plus une fois par jour
const BUDGET_MS = 8 * 60_000; // temps maximal par exécution : les zones restantes passent à la suivante
const PAUSE_MS = 5_000; // politesse envers les serveurs Overpass
const MIRRORS = [config.overpassUrl, 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export interface StoresIndex {
  v: 1;
  /** Date de mise à jour de chaque zone. */
  zones: Record<string, { box: [number, number, number, number]; at: string; count: number }>;
  /** Carrés de 1° qui ont au moins un magasin (fichier stores/<clé>.json). */
  blocks: string[];
}

/** Format compact : une ligne par magasin. */
export type StoreRow = [string, string, string, string | null, string | null, string | null, number, number, string | null, string | null, string | null];

export const blockKey = (lat: number, lon: number) => `${Math.floor(lat)}_${Math.floor(lon)}`;

export function toRow(s: ParsedStore): StoreRow {
  return [s.id, s.retailerId, s.name, s.address, s.postcode, s.city, +s.lat.toFixed(6), +s.lon.toFixed(6), s.website, s.phone, s.openingHours];
}

function blocksOfZone(box: [number, number, number, number]) {
  const keys: string[] = [];
  for (let la = box[0]; la < box[2]; la++) for (let lo = box[1]; lo < box[3]; lo++) keys.push(`${la}_${lo}`);
  return keys;
}

async function fetchZone(box: [number, number, number, number], fetchFn: typeof fetch): Promise<ParsedStore[]> {
  const b: BBox = { south: box[0], west: box[1], north: box[2], east: box[3] };
  const query = buildOverpassQuery(b, 180);
  let last: Error | null = null;
  for (const url of MIRRORS) {
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': config.userAgent },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(200_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { elements?: OsmElement[]; remark?: string };
      if (json.remark && /error|timed out|runtime/i.test(json.remark)) throw new Error(json.remark.slice(0, 120));
      return parseOverpass(json);
    } catch (e) {
      last = new Error(`${new URL(url).host} : ${(e as Error).message}`);
      log.warn(`Magasins : ${last.message}`);
    }
  }
  throw last ?? new Error('Overpass indisponible');
}

export async function exportStores(outDir: string, opts: { fetchFn?: typeof fetch; budgetMs?: number; pauseMs?: number; now?: () => number } = {}) {
  const fetchFn = opts.fetchFn ?? fetch;
  const now = opts.now ?? Date.now;
  const dir = path.join(outDir, 'stores');
  fs.mkdirSync(dir, { recursive: true });
  const indexFile = path.join(dir, 'index.json');
  let index: StoresIndex = { v: 1, zones: {}, blocks: [] };
  try {
    index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  } catch {
    /* premier passage */
  }
  const start = now();
  // Zones jamais chargées d'abord, puis les plus anciennes.
  const todo = ZONES.filter((z) => !index.zones[z.id] || now() - Date.parse(index.zones[z.id].at) > REFRESH_MS).sort(
    (a, b) => Date.parse(index.zones[a.id]?.at ?? '1970-01-01') - Date.parse(index.zones[b.id]?.at ?? '1970-01-01'),
  );
  let done = 0;
  for (const z of todo) {
    if (now() - start > (opts.budgetMs ?? BUDGET_MS)) break;
    if (done) await new Promise((r) => setTimeout(r, opts.pauseMs ?? PAUSE_MS));
    try {
      const stores = await fetchZone(z.box, fetchFn);
      const byBlock = new Map<string, StoreRow[]>();
      for (const s of stores) {
        const k = blockKey(s.lat, s.lon);
        if (!byBlock.has(k)) byBlock.set(k, []);
        byBlock.get(k)!.push(toRow(s));
      }
      // Les carrés de la zone sont entièrement réécrits (un magasin fermé disparaît).
      const keys = blocksOfZone(z.box);
      const blocks = new Set(index.blocks);
      for (const k of keys) {
        const rows = byBlock.get(k);
        const f = path.join(dir, `${k}.json`);
        if (rows?.length) {
          rows.sort((a, b) => a[0].localeCompare(b[0]));
          fs.writeFileSync(f, JSON.stringify(rows));
          blocks.add(k);
        } else {
          fs.rmSync(f, { force: true });
          blocks.delete(k);
        }
      }
      index.blocks = [...blocks].sort();
      index.zones[z.id] = { box: z.box, at: new Date(now()).toISOString(), count: stores.length };
      fs.writeFileSync(indexFile, JSON.stringify(index));
      done++;
      log.info(`Magasins : zone ${z.id} → ${stores.length} magasins`);
    } catch (e) {
      log.warn(`Magasins : zone ${z.id} en échec (${(e as Error).message}), nouvel essai à la prochaine exécution`);
    }
  }
  fs.writeFileSync(indexFile, JSON.stringify(index));
  const total = Object.values(index.zones).reduce((n, z) => n + z.count, 0);
  log.info(`Magasins : ${Object.keys(index.zones).length}/${ZONES.length} zones à jour (${done} rafraîchie(s)), ${total} magasins`);
  return index;
}
