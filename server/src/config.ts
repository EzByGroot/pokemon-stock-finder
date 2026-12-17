import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

function num(name: string, def: number): number {
  const v = process.env[name];
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : def;
}

export const config = {
  port: num('PORT', 8787),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: process.env.DATA_DIR ?? path.join(root, 'data'),
  webDist: process.env.WEB_DIST ?? path.join(root, 'web', 'dist'),
  /** Identifiant envoyé aux sites interrogés (bonne pratique : s'identifier honnêtement). */
  userAgent:
    process.env.USER_AGENT ??
    'PokemonStockFinder/0.1 (outil personnel de suivi de stock; respecte robots.txt)',
  /** Intervalle de vérification des pages produits surveillées (minutes). */
  checkIntervalMin: num('CHECK_INTERVAL_MIN', 30),
  /** Délai minimum entre deux requêtes vers un même domaine (secondes). */
  perHostDelaySec: num('PER_HOST_DELAY_SEC', 10),
  /** Durée de cache des réponses HTTP (minutes). */
  httpCacheTtlMin: num('HTTP_CACHE_TTL_MIN', 15),
  /** Durée de validité des magasins OpenStreetMap en cache (jours). */
  storesTtlDays: num('STORES_TTL_DAYS', 14),
  overpassUrl: process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter',
  nominatimUrl: process.env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org',
  tcgdexUrl: process.env.TCGDEX_URL ?? 'https://api.tcgdex.net/v2/fr',
  vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:admin@localhost',
  /** Désactive le planificateur (tests). */
  disableScheduler: process.env.DISABLE_SCHEDULER === '1',
};

export const RADIUS_STEPS_KM = [5, 10, 20, 30, 50, 75, 100, 150, 200] as const;
