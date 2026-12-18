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

/** Carrés 2° × 2° sans territoire français. */
const SEA = new Set(['41_-6', '41_-4', '43_-6', '43_-4', '45_-6', '45_8', '49_-6', '49_-4', '49_8']);

/** Grandes zones interrogées (sud, ouest, nord, est en degrés entiers). */
export const ZONES: { id: string; box: [number, number, number, number] }[] = [
  // France métropolitaine (Corse comprise) : grille de 2° × 2° (des zones plus grandes
  // dépassent les limites des serveurs Overpass publics). Les carrés en pleine mer sont omis.
  ...[41, 43, 45, 47, 49].flatMap((s) =>
    [-6, -4, -2, 0, 2, 4, 6, 8]
      .filter((w) => !SEA.has(`${s}_${w}`))
      .map((w) => ({ id: `z${s}_${w}`, box: [s, w, s + 2, w + 2] as [number, number, number, number] })),
  ),
  { id: 'z51_2', box: [51, 2, 52, 3] }, // Dunkerque
  // Outre-mer.
  { id: 'antilles', box: [14, -62, 17, -60] },
  { id: 'guyane', box: [2, -55, 6, -51] },
  { id: 'reunion', box: [-22, 55, -20, 56] },
  { id: 'mayotte', box: [-14, 44, -12, 46] },
];

/** Version des règles de classement : la changer fait recharger toutes les zones (ex. nouvelle catégorie « Boutique TCG »). */
export const RULES_VERSION = 2;
export const REFRESH_MS = 20 * 3600_000; // une zone est redemandée au plus une fois par jour
const BUDGET_MS = 8 * 60_000; // temps maximal par exécution : les zones restantes passent à la suivante
const PAUSE_MS = 5_000; // politesse envers les serveurs Overpass
const PAUSE_AFTER_ERROR_MS = 20_000; // serveurs saturés : on leur laisse le temps de souffler
const MIRRORS = [config.overpassUrl, 'https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export interface StoresIndex {
  v: 1;
  /** Date de mise à jour de chaque zone. */
  zones: Record<string, { box: [number, number, number, number]; at: string; count: number; rules?: number }>;
  /** Carrés de 1° qui ont au moins un magasin (fichier stores/<clé>.json). */
  blocks: string[];
}

/** Format compact : une ligne par magasin. */
export type StoreRow = [string, string, string, string | null, string | null, string | null, number, number, string | null, string | null, string | null];

export const blockKey = (lat: number, lon: number) => `${Math.floor(lat)}_${Math.floor(lon)}`;

export function toRow(s: ParsedStore): StoreRow {
  return [s.id, s.retailerId, s.name, s.address, s.postcode, s.city, +s.lat.toFixed(6), +s.lon.toFixed(6), s.website, s.phone, s.openingHours];
}

const inAnyZone = (k: string) => {
  const [la, lo] = k.split('_').map(Number);
  return ZONES.some((z) => la >= z.box[0] && la < z.box[2] && lo >= z.box[1] && lo < z.box[3]);
};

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
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) {
        // Page d'erreur Overpass (XML/HTML) : on en extrait le message.
        throw new Error(text.match(/<strong[^>]*>Error<\/strong>:?\s*([^<]{1,140})/i)?.[1]?.trim() ?? 'réponse invalide (serveur surchargé)');
      }
      const json = JSON.parse(text) as { elements?: OsmElement[]; remark?: string };
      if (json.remark && /error|timed out|runtime/i.test(json.remark)) throw new Error(json.remark.slice(0, 120));
      return parseOverpass(json);
    } catch (e) {
      last = new Error(`${new URL(url).host} : ${(e as Error).message}`);
      log.warn(`Magasins : ${last.message}`);
    }
  }
  throw last ?? new Error('Overpass indisponible');
}

/** Zones d'un ancien découpage : gardées tant que leurs carrés ne sont pas couverts par les nouvelles. */
function dropLegacyZones(index: StoresIndex) {
  const current = new Set(ZONES.map((z) => z.id));
  const covered = new Set(ZONES.filter((z) => index.zones[z.id]).flatMap((z) => blocksOfZone(z.box)));
  for (const [id, z] of Object.entries(index.zones)) {
    if (!current.has(id) && blocksOfZone(z.box).every((k) => covered.has(k) || !inAnyZone(k))) delete index.zones[id];
  }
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
  // Zones jamais chargées, puis chargées avec d'anciennes règles, puis les plus anciennes.
  const rank = (id: string) => (!index.zones[id] ? 0 : index.zones[id].rules !== RULES_VERSION ? 1 : 2);
  const todo = ZONES.filter((z) => rank(z.id) < 2 || now() - Date.parse(index.zones[z.id].at) > REFRESH_MS).sort(
    (a, b) => rank(a.id) - rank(b.id) || Date.parse(index.zones[a.id]?.at ?? '1970-01-01') - Date.parse(index.zones[b.id]?.at ?? '1970-01-01'),
  );
  let done = 0;
  let failed = false;
  let first = true;
  for (const z of todo) {
    if (now() - start > (opts.budgetMs ?? BUDGET_MS)) break;
    if (!first) await new Promise((r) => setTimeout(r, opts.pauseMs ?? (failed ? PAUSE_AFTER_ERROR_MS : PAUSE_MS)));
    first = false;
    failed = false;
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
      index.zones[z.id] = { box: z.box, at: new Date(now()).toISOString(), count: stores.length, rules: RULES_VERSION };
      fs.writeFileSync(indexFile, JSON.stringify(index));
      done++;
      log.info(`Magasins : zone ${z.id} → ${stores.length} magasins`);
    } catch (e) {
      failed = true;
      log.warn(`Magasins : zone ${z.id} en échec (${(e as Error).message}), nouvel essai à la prochaine exécution`);
    }
  }
  dropLegacyZones(index);
  fs.writeFileSync(indexFile, JSON.stringify(index));
  const total = Object.values(index.zones).reduce((n, z) => n + z.count, 0);
  log.info(`Magasins : ${Object.keys(index.zones).length}/${ZONES.length} zones à jour (${done} rafraîchie(s)), ${total} magasins`);
  return index;
}
