/**
 * VERSION AUTONOME (GitHub Pages, gratuite, sans serveur permanent).
 * L'API est exécutée dans le navigateur avec de VRAIES sources :
 *  - magasins : OpenStreetMap, pré-calculé chaque jour pour la France (stores/*.json),
 *    et interrogé directement (Overpass) ailleurs ;
 *  - villes : Nominatim (OpenStreetMap) ;
 *  - stock en ligne + prix : stock.json, généré toutes les 30 min par GitHub Actions
 *    à partir des pages produits listées dans data/links.json ;
 *  - stock en magasin : vos signalements (enregistrés dans ce navigateur).
 * Aucune donnée n'est inventée : sans information, le stock est « inconnu ».
 */
import bundled from '../preview/data.json';
import { buildOverpassQuery, parseOverpass, type ParsedStore } from '../../../server/src/stores/osm-query';
import { bboxAround, tileBBox, tilesForBBox, unionBBox, haversineKm } from '../../../server/src/lib/geo';
import type { StockItem, StockStatus } from '../lib/types';

export class LocalError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// Serveurs Overpass publics (autorisant les requêtes depuis un navigateur), essayés dans l'ordre.
const OVERPASS = [
  import.meta.env.VITE_OVERPASS_URL || 'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const TILE_TTL = 14 * 86400_000;

type Obs = { productId: string; retailerId: string; storeId: string; status: StockStatus; price: number | null; note: string | null; checkedAt: string };
type Rule = { id: number; productId: string; retailerIds: string[]; maxDistanceKm: number; lat: number; lon: number; includeOnline: boolean; enabled: boolean; createdAt: string };
type Notif = { id: number; ruleId: number; productId: string; retailerId: string; storeId: string | null; status: StockStatus; price: number | null; url: string | null; title: string; body: string; distanceKm: number | null; createdAt: string; readAt: string | null };
interface State {
  reports: Obs[];
  rules: Rule[];
  notifs: Notif[];
  favorites: string[];
  notificationsEnabled: boolean;
  seenOnline: Record<string, StockStatus>; // dernier statut connu des offres en ligne (pour détecter les retours en stock)
  seq: number;
  /** Boutiques absentes d'OpenStreetMap, ajoutées à la main sur cet appareil. */
  customStores?: ParsedStore[];
}
interface Snapshot {
  generatedAt: string | null;
  products: { id: string; name: string; category: string; setId: string | null; setName: string | null; imageUrl: string | null; ean: string | null; releaseDate: string | null; source: string; isDemo: boolean }[];
  sets: unknown[];
  online: StockItem[];
  links: { id: number; productId: string; retailerId: string; retailerName: string; url: string; enabled: boolean; lastCheckedAt: string | null; lastStatus: StockStatus | null; lastError: string | null; isDemo: boolean }[];
}

/** AbortSignal.timeout n'existe pas sur les anciens iPhone (iOS < 16). */
function timeoutSignal(ms: number): AbortSignal {
  const c = new AbortController();
  setTimeout(() => c.abort(new DOMException('délai dépassé', 'TimeoutError')), ms);
  return c.signal;
}

const KEY = 'psf.local.v1';
const ls = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* quota ou stockage indisponible */
    }
  },
};
const S: State = { reports: [], rules: [], notifs: [], favorites: [], notificationsEnabled: true, seenOnline: {}, seq: 1, ...ls.get<Partial<State>>(KEY, {}) };
const save = () => ls.set(KEY, S);

const retailers = bundled.retailers as { id: string; name: string; color: string }[];
const rById = (id: string) =>
  retailers.find((r) => r.id === id) ?? (id.startsWith('web:') ? { id, name: id.slice(4), color: '#64748b' } : undefined);

/* ───────────── Instantané stock.json (pages produits) ───────────── */
let snap: Snapshot = { generatedAt: null, products: bundled.products as Snapshot['products'], sets: bundled.sets, online: [], links: [] };
let snapLoadedAt = 0;
async function loadSnapshot(force = false) {
  if (!force && Date.now() - snapLoadedAt < 5 * 60_000) return snap;
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}stock.json?t=${Math.floor(Date.now() / 60_000)}`, { signal: timeoutSignal(10_000) });
    if (r.ok) {
      const s = (await r.json()) as Snapshot;
      if (s.products?.length) snap = s;
      snapLoadedAt = Date.now();
      checkOnlineTransitions();
    }
  } catch {
    /* hors ligne : on garde la dernière version */
  }
  return snap;
}

/* ───────────── Magasins OpenStreetMap ───────────── */
type CachedStore = ParsedStore & { tile?: string };
const STORE_KEY = 'psf.local.stores.v1';
const storeCache: { tiles: Record<string, number>; stores: Record<string, CachedStore> } = ls.get(STORE_KEY, { tiles: {}, stores: {} });

/*
 * Chargement par blocs de 1° × 1° (≈ 110 × 80 km), du plus proche au plus lointain :
 * une seule requête pour 200 km de rayon est trop lourde (erreur 504 d'Overpass).
 * Les blocs proches sont attendus ; les autres se chargent en arrière-plan et la page
 * se met à jour au fur et à mesure (événement « psf:stores »).
 */
const BLOCK_DEG = 1;
const REQUEST_TIMEOUT_MS = 40_000; // par serveur Overpass
const MAX_WAIT_MS = 12_000; // l'écran n'attend jamais plus longtemps : la suite arrive en arrière-plan
const WORKERS = 2; // Overpass accepte ~2 requêtes simultanées par appareil

type Job = { key: string; tiles: string[]; dist: number; near: boolean; gen: number; done: Promise<boolean>; resolve: (ok: boolean) => void };
const jobs = new Map<string, Job>(); // en attente ou en cours
const pending: Job[] = [];
let active = 0;
let lastError: string | null = null;
let retries = 0;
let lastZone = '';
let generation = 0; // change à chaque nouvelle zone : les blocs lointains d'une ancienne zone sont abandonnés

function saveStoreCache() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(storeCache));
  } catch {
    /* cache trop gros : il reste en mémoire pour cette session */
  }
}

/*
 * Magasins pré-calculés : GitHub Actions récupère chaque jour les magasins de toute la France
 * et les publie avec le site (stores/<lat>_<lon>.json, un fichier par carré de 1°).
 * Le téléphone les charge en une fraction de seconde, sans dépendre des serveurs Overpass.
 * Overpass n'est interrogé directement que hors des zones couvertes (étranger, données absentes).
 */
type StoreRow = [string, string, string, string | null, string | null, string | null, number, number, string | null, string | null, string | null];
type StaticIndex = { zones: Record<string, { box: [number, number, number, number]; at: string }>; blocks: string[] };
let staticIndex: StaticIndex | null = null;
let staticIndexAt = 0;
const staticStores = new Map<string, CachedStore>();
const staticBlocks = new Map<string, Promise<boolean>>();
const blockOfTile = (t: string) => {
  const [la, lo] = t.split(':').map(Number);
  return `${Math.floor(la)}_${Math.floor(lo)}`;
};

async function loadStaticIndex(): Promise<StaticIndex | null> {
  if (staticIndex && Date.now() - staticIndexAt < 30 * 60_000) return staticIndex;
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}stores/index.json?t=${Math.floor(Date.now() / 1_800_000)}`, { signal: timeoutSignal(8_000) });
    if (r.ok) {
      staticIndex = (await r.json()) as StaticIndex;
      staticIndexAt = Date.now();
    }
  } catch {
    /* site injoignable : on garde la version précédente, sinon Overpass */
  }
  return staticIndex;
}

function zoneOf(idx: StaticIndex, block: string) {
  const [la, lo] = block.split('_').map(Number);
  return Object.values(idx.zones).find((z) => la >= z.box[0] && la < z.box[2] && lo >= z.box[1] && lo < z.box[3]);
}

function loadStaticBlock(idx: StaticIndex, key: string): Promise<boolean> {
  const known = staticBlocks.get(key);
  if (known) return known;
  const p = (async () => {
    if (!idx.blocks.includes(key)) return true; // carré couvert mais sans magasin (mer, montagne…)
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}stores/${key}.json?v=${encodeURIComponent(zoneOf(idx, key)?.at ?? '')}`, { signal: timeoutSignal(15_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      for (const [id, retailerId, name, address, postcode, city, lat, lon, website, phone, openingHours] of (await r.json()) as StoreRow[]) {
        staticStores.set(id, { id, retailerId, name, address, postcode, city, lat, lon, website, phone, openingHours });
      }
      return true;
    } catch {
      staticBlocks.delete(key); // nouvel essai au prochain affichage
      return false;
    }
  })();
  staticBlocks.set(key, p);
  return p;
}

const getStore = (id: string): CachedStore | undefined => staticStores.get(id) ?? storeCache.stores[id] ?? S.customStores?.find((s) => s.id === id);

/** Garde un magasin dans le stockage du téléphone (magasin consulté ou signalé). */
function keepStore(s: CachedStore) {
  if (storeCache.stores[s.id] || s.id.startsWith('user:')) return; // boutiques ajoutées à la main : déjà dans S.customStores
  storeCache.stores[s.id] = s;
  saveStoreCache();
}

async function overpass(query: string): Promise<{ elements: never[] }> {
  let last: Error | null = null;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: timeoutSignal(REQUEST_TIMEOUT_MS) });
      if (r.ok) return r.json();
      last = new Error(r.status === 429 ? 'serveur saturé, HTTP 429' : `HTTP ${r.status}`);
    } catch (e) {
      last = (e as Error).name === 'TimeoutError' ? new Error('délai dépassé') : new Error('serveur injoignable');
    }
  }
  throw last ?? new Error('Overpass indisponible');
}

/** File d'attente : blocs proches de la zone actuelle d'abord, blocs d'anciennes zones abandonnés. */
function pump() {
  while (active < WORKERS && pending.length) {
    pending.sort((x, y) => Number(y.gen === generation) - Number(x.gen === generation) || Number(y.near) - Number(x.near) || x.dist - y.dist);
    const job = pending.shift()!;
    if (job.gen !== generation && !job.near) {
      jobs.delete(job.key);
      job.resolve(false);
      continue;
    }
    active++;
    void runJob(job).then((ok) => {
      active--;
      jobs.delete(job.key);
      if (ok) {
        failures.delete(job.key);
        notifyStores();
      } else {
        const f = failures.get(job.key);
        failures.set(job.key, { at: Date.now(), n: (f?.n ?? 0) + 1 });
      }
      pump();
    });
  }
}

async function runJob(job: Job): Promise<boolean> {
  try {
    const json = await overpass(buildOverpassQuery(unionBBox(job.tiles.map(tileBBox)), 35));
    for (const st of parseOverpass(json)) storeCache.stores[st.id] = st;
    for (const t of job.tiles) storeCache.tiles[t] = Date.now();
    saveStoreCache();
    lastError = null;
    job.resolve(true);
    return true;
  } catch (e) {
    lastError = (e as Error).message;
    job.resolve(false);
    return false;
  }
}

/** Échecs récents par bloc : on attend avant de redemander (30 s, 60 s, 2 min… jusqu'à 10 min). */
const failures = new Map<string, { at: number; n: number }>();

function loadBlock(key: string, tiles: string[], dist: number, near: boolean): Promise<boolean> {
  const f = failures.get(key);
  if (f && Date.now() - f.at < Math.min(30_000 * 2 ** (f.n - 1), 600_000)) return Promise.resolve(false);
  const existing = jobs.get(key);
  if (existing) {
    existing.gen = generation; // toujours utile pour la zone actuelle
    existing.near ||= near;
    existing.dist = Math.min(existing.dist, dist);
    return existing.done;
  }
  let resolve!: (ok: boolean) => void;
  const done = new Promise<boolean>((r) => (resolve = r));
  const job: Job = { key, tiles, dist, near, gen: generation, done, resolve };
  jobs.set(key, job);
  pending.push(job);
  pump();
  return done;
}

let notifyTimer: ReturnType<typeof setTimeout> | null = null;
function notifyStores() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    window.dispatchEvent(new Event('psf:stores'));
  }, 1500);
}

type CoverageResult = { status: 'ok' | 'refreshed' | 'error' | 'loading'; message?: string };

async function ensureCoverage(lat: number, lon: number, radius: number): Promise<CoverageResult> {
  const fresh = (t: string) => storeCache.tiles[t] && Date.now() - storeCache.tiles[t] <= TILE_TTL;
  const all = tilesForBBox(bboxAround(lat, lon, radius));
  // 1. Fichiers pré-calculés du site (France) : rapides et fiables.
  const covered = new Set<string>();
  const idx = await loadStaticIndex();
  if (idx) {
    const keys = [...new Set(all.map(blockOfTile))].filter((k) => zoneOf(idx, k));
    const ok = await Promise.all(keys.map((k) => loadStaticBlock(idx, k)));
    keys.forEach((k, i) => ok[i] && covered.add(k));
  }
  // 2. Le reste (hors France, ou fichiers momentanément injoignables) : Overpass.
  const missing = all.filter((t) => !covered.has(blockOfTile(t)) && !fresh(t));
  if (!missing.length) {
    retries = 0;
    return { status: 'ok' };
  }
  const zone = `${lat.toFixed(2)}:${lon.toFixed(2)}:${radius}`;
  if (zone !== lastZone) {
    lastZone = zone;
    generation++;
  }
  const groups = new Map<string, string[]>();
  for (const t of missing) {
    const [tl, tn] = t.split(':').map(Number);
    const key = `${Math.floor(tl / BLOCK_DEG)}:${Math.floor(tn / BLOCK_DEG)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const nearLimit = Math.min(radius, 30);
  const waits: Promise<boolean>[] = [];
  let far = 0;
  for (const [key, tiles] of groups) {
    const b = unionBBox(tiles.map(tileBBox));
    const dist = haversineKm(lat, lon, Math.min(Math.max(lat, b.south), b.north), Math.min(Math.max(lon, b.west), b.east));
    const near = dist <= nearLimit;
    const p = loadBlock(key, tiles, dist, near);
    if (near) waits.push(p);
    else far++;
  }
  // On attend les blocs proches, mais jamais plus de MAX_WAIT_MS : la page s'affiche
  // avec ce qui est déjà connu et se met à jour toute seule ensuite.
  const timeout = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), MAX_WAIT_MS));
  const res = await Promise.race([Promise.all(waits), timeout]);
  if (res === 'timeout') return { status: 'loading', message: 'Recherche des magasins en cours (le serveur OpenStreetMap répond lentement)… la page se mettra à jour automatiquement.' };
  if (res.includes(false)) {
    if (retries < 6) {
      retries++;
      setTimeout(() => window.dispatchEvent(new Event('psf:stores')), 30_000 * 2 ** (retries - 1) + 1000);
    }
    return { status: 'error', message: `Impossible de récupérer les magasins OpenStreetMap (${lastError ?? 'erreur'}). Nouvel essai automatique dans un instant.` };
  }
  retries = 0;
  if (far) return { status: 'loading', message: `Chargement des magasins plus lointains : ${far} zone(s) restante(s)…` };
  return { status: 'refreshed' };
}

function storesIn(lat: number, lon: number, radius: number, rets: string[] = []) {
  const merged = new Map<string, CachedStore>(Object.entries(storeCache.stores));
  for (const [id, s] of staticStores) merged.set(id, s);
  for (const s of S.customStores ?? []) merged.set(s.id, s);
  return [...merged.values()]
    .filter((s) => !rets.length || rets.includes(s.retailerId))
    .map((s) => ({ s, d: haversineKm(lat, lon, s.lat, s.lon) }))
    .filter((x) => x.d <= radius)
    .sort((a, b) => a.d - b.d);
}

function serStore(s: ParsedStore, d?: number) {
  const r = rById(s.retailerId);
  return {
    id: s.id,
    retailerId: s.retailerId,
    retailerName: r?.name ?? s.retailerId,
    retailerColor: r?.color ?? '#64748b',
    name: s.name,
    address: [s.address, [s.postcode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null,
    lat: s.lat,
    lon: s.lon,
    website: s.website,
    phone: s.phone,
    openingHours: s.openingHours,
    source: s.id.startsWith('user:') ? 'user' : 'osm',
    isDemo: false,
    distanceKm: d != null ? Math.round(d * 10) / 10 : undefined,
  };
}

/* ───────────── Requêtes de stock ───────────── */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const matches = (name: string, q?: string | null) => !q || norm(q).split(/\s+/).filter(Boolean).every((w) => norm(name).includes(w));
const RANK: Record<StockStatus, number> = { in_stock: 0, limited: 1, unknown: 2, out_of_stock: 3 };
const productById = (id: string) => snap.products.find((p) => p.id === id);

function allItems(c?: { lat: number; lon: number }): StockItem[] {
  const store: StockItem[] = S.reports.flatMap((o) => {
    const st = getStore(o.storeId);
    const p = productById(o.productId);
    if (!st || !p) return [];
    const r = rById(o.retailerId);
    const d = c ? haversineKm(c.lat, c.lon, st.lat, st.lon) : null;
    return [
      {
        product: { id: p.id, name: p.name, category: p.category, imageUrl: p.imageUrl, setName: p.setName },
        retailer: { id: o.retailerId, name: r?.name ?? o.retailerId, color: r?.color ?? '#64748b' },
        store: serStore(st, d ?? undefined),
        scope: 'store' as const,
        status: o.status,
        price: o.price,
        currency: 'EUR',
        url: st.website,
        source: 'user-report',
        note: o.note,
        isDemo: false,
        checkedAt: o.checkedAt,
        distanceKm: d != null ? Math.round(d * 10) / 10 : null,
      },
    ];
  });
  return [...store, ...snap.online.map((o) => ({ ...o, product: { ...o.product, imageUrl: productById(o.product.id)?.imageUrl ?? o.product.imageUrl } }))];
}

function query(p: URLSearchParams, extra: { productId?: string; storeId?: string; includeOnline?: boolean } = {}) {
  const lat = p.get('lat') ? Number(p.get('lat')) : undefined;
  const lon = p.get('lon') ? Number(p.get('lon')) : undefined;
  const radius = p.get('radius') ? Number(p.get('radius')) : undefined;
  const cats = p.get('category')?.split(',').filter(Boolean) ?? [];
  const rets = p.get('retailers')?.split(',').filter(Boolean) ?? [];
  const minP = p.get('minPrice') ? Number(p.get('minPrice')) : undefined;
  const maxP = p.get('maxPrice') ? Number(p.get('maxPrice')) : undefined;
  const pid = extra.productId ?? p.get('productId');
  const includeOnline = extra.includeOnline ?? p.get('includeOnline') !== '0';
  const c = lat != null && lon != null ? { lat, lon } : undefined;
  const items = allItems(c)
    .filter((it) => (!pid || it.product.id === pid) && (!extra.storeId || it.store?.id === extra.storeId))
    .filter((it) => includeOnline || it.scope === 'store')
    .filter((it) => !rets.length || rets.includes(it.retailer.id))
    .filter((it) => it.scope === 'online' || !c || radius == null || (it.distanceKm ?? 1e9) <= radius)
    .filter((it) => !cats.length || cats.includes(it.product.category))
    .filter((it) => matches(it.product.name, p.get('q')))
    .filter((it) => minP == null || (it.price != null && it.price >= minP))
    .filter((it) => maxP == null || (it.price != null && it.price <= maxP))
    .filter((it) => p.get('onlyAvailable') !== '1' || it.status === 'in_stock' || it.status === 'limited');
  const sort = p.get('sort') ?? 'distance';
  const dist = (a: StockItem, b: StockItem) => (a.distanceKm ?? (a.scope === 'online' ? 9e9 : 9e8)) - (b.distanceKm ?? (b.scope === 'online' ? 9e9 : 9e8));
  const price = (a: StockItem, b: StockItem) => (a.price ?? 1e9) - (b.price ?? 1e9);
  const stat = (a: StockItem, b: StockItem) => RANK[a.status] - RANK[b.status];
  items.sort((a, b) =>
    sort === 'price' ? price(a, b) || stat(a, b) : sort === 'availability' ? stat(a, b) || dist(a, b) : sort === 'recent' ? b.checkedAt.localeCompare(a.checkedAt) : dist(a, b) || stat(a, b),
  );
  return items.slice(0, 300);
}

function summarize(items: StockItem[]) {
  const by = new Map<string, { inStock: number; limited: number; outOfStock: number; unknown: number; minPrice: number | null; best: StockStatus; lastCheckedAt: string | null; nearestKm: number | null }>();
  for (const it of items) {
    const s = by.get(it.product.id) ?? { inStock: 0, limited: 0, outOfStock: 0, unknown: 0, minPrice: null, best: 'unknown' as StockStatus, lastCheckedAt: null, nearestKm: null };
    if (it.status === 'in_stock') s.inStock++;
    else if (it.status === 'limited') s.limited++;
    else if (it.status === 'out_of_stock') s.outOfStock++;
    else s.unknown++;
    const av = it.status === 'in_stock' || it.status === 'limited';
    if (av && it.price != null) s.minPrice = s.minPrice == null ? it.price : Math.min(s.minPrice, it.price);
    if (!s.lastCheckedAt || it.checkedAt > s.lastCheckedAt) s.lastCheckedAt = it.checkedAt;
    if (av && it.distanceKm != null) s.nearestKm = s.nearestKm == null ? it.distanceKm : Math.min(s.nearestKm, it.distanceKm);
    s.best = s.inStock ? 'in_stock' : s.limited ? 'limited' : s.outOfStock ? 'out_of_stock' : 'unknown';
    by.set(it.product.id, s);
  }
  return by;
}

/* ───────────── Alertes ───────────── */
const available = (s: StockStatus | null | undefined) => s === 'in_stock' || s === 'limited';

async function systemNotify(title: string, body: string, url: string) {
  if (!S.notificationsEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted' || localStorage.getItem('psf.notif') !== '1') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: `${import.meta.env.BASE_URL}icon.svg`, data: { url }, tag: url });
    else new Notification(title, { body });
  } catch {
    /* ignoré */
  }
}

function notify(rule: Rule, it: { productId: string; retailerId: string; storeId: string | null; status: StockStatus; price: number | null; url: string | null; where: string; distanceKm: number | null }) {
  const name = productById(it.productId)?.name ?? it.productId;
  const title = `${it.status === 'limited' ? 'Stock limité' : 'En stock'} : ${name}`;
  const body = `${it.where}${it.price != null ? ` · ${it.price.toFixed(2).replace('.', ',')} €` : ''}`;
  S.notifs.unshift({ id: S.seq++, ruleId: rule.id, productId: it.productId, retailerId: it.retailerId, storeId: it.storeId, status: it.status, price: it.price, url: it.url, title, body, distanceKm: it.distanceKm, createdAt: new Date().toISOString(), readAt: null });
  S.notifs = S.notifs.slice(0, 200);
  systemNotify(title, body, new URL(`#/produit/${encodeURIComponent(it.productId)}`, location.href.split('#')[0]).href);
}

/** Détecte les retours en stock dans l'instantané des pages produits. */
function checkOnlineTransitions() {
  let changed = false;
  for (const o of snap.online) {
    const key = `${o.product.id}|${o.url}`;
    const prev = S.seenOnline[key];
    if (o.status !== 'unknown') {
      if (available(o.status) && prev !== undefined && !available(prev)) {
        for (const r of S.rules.filter((x) => x.enabled && x.includeOnline && x.productId === o.product.id && (!x.retailerIds.length || x.retailerIds.includes(o.retailer.id))))
          notify(r, { productId: o.product.id, retailerId: o.retailer.id, storeId: null, status: o.status, price: o.price, url: o.url, where: `${o.retailer.name} — en ligne`, distanceKm: null });
      }
      S.seenOnline[key] = o.status;
      changed = true;
    }
  }
  if (changed) save();
}

/* ───────────── Routeur de l'API locale ───────────── */
export async function localRequest(method: string, url: string, body?: any): Promise<unknown> {
  const u = new URL(url, 'https://local.app');
  const p = u.searchParams;
  const path = u.pathname;
  const m = (re: RegExp) => path.match(re);
  await loadSnapshot();
  let res: unknown;

  if (path === '/api/settings') {
    if (method !== 'GET' && body?.notificationsEnabled != null) S.notificationsEnabled = body.notificationsEnabled;
    res = { demoMode: false, notificationsEnabled: S.notificationsEnabled };
  } else if (path === '/api/retailers') res = bundled.retailers;
  else if (path === '/api/categories') res = bundled.categories;
  else if (path === '/api/sets') res = snap.sets;
  else if (path === '/api/favorites') res = { productIds: S.favorites };
  else if (m(/^\/api\/favorites\/(.+)$/)) {
    const id = decodeURIComponent(m(/^\/api\/favorites\/(.+)$/)![1]);
    S.favorites = S.favorites.filter((f) => f !== id);
    if (method === 'PUT') S.favorites.unshift(id);
    res = { ok: true };
  } else if (path === '/api/stores' && method === 'POST') {
    const name = String(body?.name ?? '').trim();
    const lat = Number(body?.lat), lon = Number(body?.lon);
    if (name.length < 2 || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new LocalError('Nom et emplacement de la boutique obligatoires');
    const st: ParsedStore = {
      id: `user:${Date.now().toString(36)}${S.seq++}`,
      retailerId: body.kind === 'independant' ? 'independant' : 'tcg',
      name: name.slice(0, 120),
      address: body.address?.trim() || null,
      postcode: null,
      city: null,
      lat,
      lon,
      website: body.website?.trim() || null,
      phone: body.phone?.trim() || null,
      openingHours: null,
    };
    S.customStores = [...(S.customStores ?? []), st];
    save();
    notifyStores();
    res = { store: serStore(st) };
  } else if (method === 'DELETE' && m(/^\/api\/stores\/(.+)$/)) {
    const id = decodeURIComponent(m(/^\/api\/stores\/(.+)$/)![1]);
    if (!S.customStores?.some((s) => s.id === id)) throw new LocalError('Seules les boutiques ajoutées à la main peuvent être supprimées', 404);
    S.customStores = S.customStores.filter((s) => s.id !== id);
    if (storeCache.stores[id]) {
      delete storeCache.stores[id];
      saveStoreCache();
    }
    S.reports = S.reports.filter((o) => o.storeId !== id);
    save();
    notifyStores();
    res = { ok: true };
  } else if (path === '/api/stores' || path === '/api/summary') {
    const lat = Number(p.get('lat')), lon = Number(p.get('lon')), radius = Number(p.get('radius') ?? 20);
    const coverage = await ensureCoverage(lat, lon, radius);
    const rets = p.get('retailers')?.split(',').filter(Boolean) ?? [];
    const near = storesIn(lat, lon, radius, rets);
    const items = query(p);
    if (path === '/api/stores') {
      res = {
        coverage,
        count: near.length,
        stores: near.slice(0, 1500).map(({ s, d }) => {
          const its = items.filter((i) => i.store?.id === s.id);
          return {
            ...serStore(s, d),
            stock: its.length
              ? {
                  inStock: its.filter((i) => i.status === 'in_stock').length,
                  limited: its.filter((i) => i.status === 'limited').length,
                  outOfStock: its.filter((i) => i.status === 'out_of_stock').length,
                  unknown: its.filter((i) => i.status === 'unknown').length,
                  lastCheckedAt: its.map((i) => i.checkedAt).sort().pop() ?? null,
                }
              : null,
          };
        }),
      };
    } else {
      const av = items.filter((i) => available(i.status));
      const counts = new Map<string, number>();
      near.forEach(({ s }) => counts.set(s.retailerId, (counts.get(s.retailerId) ?? 0) + 1));
      res = {
        coverage,
        storesCount: near.length,
        retailersNearby: [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
        productsAvailable: [...summarize(items).values()].filter((s) => s.inStock || s.limited).length,
        offersAvailable: av.length,
        storesWithStock: new Set(av.filter((a) => a.store).map((a) => a.store!.id)).size,
        latestAvailable: [...av].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt)).slice(0, 12),
        nearestAvailable: av.filter((a) => a.store).slice(0, 8),
        demoMode: false,
        lastCheckAt: items.map((i) => i.checkedAt).sort().pop() ?? snap.generatedAt,
      };
    }
  } else if (m(/^\/api\/stores\/(.+)$/)) {
    const id = decodeURIComponent(m(/^\/api\/stores\/(.+)$/)![1]);
    if (!getStore(id)) await Promise.all(staticBlocks.values()); // chargement en cours
    const s = getStore(id);
    if (!s) throw new LocalError('Magasin introuvable', 404);
    keepStore(s); // fiche consultée : disponible même après rechargement de la page
    p.set('sort', 'availability');
    res = { store: serStore(s), items: query(p, { storeId: id }) };
  } else if (path === '/api/stock') {
    const items = query(p);
    res = { count: items.length, items };
  } else if (path === '/api/products' && method === 'GET') {
    const items = query(new URLSearchParams([...['lat', 'lon', 'radius', 'retailers'].flatMap((k) => (p.get(k) ? [[k, p.get(k)!]] : []))]));
    const sums = summarize(items);
    const cats = p.get('category')?.split(',').filter(Boolean) ?? [];
    const minP = p.get('minPrice') ? Number(p.get('minPrice')) : null;
    const maxP = p.get('maxPrice') ? Number(p.get('maxPrice')) : null;
    const list = snap.products
      .filter((x) => matches(`${x.name} ${x.setName ?? ''}`, p.get('q')) && (!cats.length || cats.includes(x.category)))
      .map((x) => ({ ...x, summary: sums.get(x.id) ?? null, favorite: S.favorites.includes(x.id) }))
      .filter((x) => p.get('onlyAvailable') !== '1' || (x.summary && (x.summary.inStock || x.summary.limited)))
      .filter((x) => minP == null || (x.summary?.minPrice != null && x.summary.minPrice >= minP))
      .filter((x) => maxP == null || (x.summary?.minPrice != null && x.summary.minPrice <= maxP));
    const sort = p.get('sort');
    if (sort === 'price') list.sort((a, b) => (a.summary?.minPrice ?? 1e9) - (b.summary?.minPrice ?? 1e9));
    else if (sort === 'availability') list.sort((a, b) => RANK[a.summary?.best ?? 'unknown'] - RANK[b.summary?.best ?? 'unknown']);
    else if (sort === 'distance') list.sort((a, b) => (a.summary?.nearestKm ?? 1e9) - (b.summary?.nearestKm ?? 1e9));
    res = { count: list.length, products: list };
  } else if (m(/^\/api\/products\/(.+)$/) && method === 'GET') {
    const id = decodeURIComponent(m(/^\/api\/products\/(.+)$/)![1]);
    const prod = productById(id);
    if (!prod) throw new LocalError('Produit introuvable', 404);
    const items = query(p, { productId: id });
    res = { product: { ...prod, favorite: S.favorites.includes(id) }, items, summary: summarize(items).get(id) ?? null, links: snap.links.filter((l) => l.productId === id) };
  } else if (path === '/api/products' || path.startsWith('/api/links')) {
    throw new LocalError('Dans la version gratuite, les pages produits se gèrent dans le fichier data/links.json du dépôt GitHub (voir « Surveiller une page produit »).');
  } else if (path === '/api/reports') {
    const st = getStore(body.storeId);
    if (!st) throw new LocalError('Magasin introuvable', 404);
    keepStore(st);
    const prev = S.reports.find((o) => o.productId === body.productId && o.storeId === body.storeId);
    const o: Obs = { productId: body.productId, retailerId: st.retailerId, storeId: st.id, status: body.status, price: body.price ?? null, note: body.note ?? null, checkedAt: new Date().toISOString() };
    S.reports = S.reports.filter((x) => x !== prev);
    S.reports.push(o);
    if (available(o.status) && !(prev && available(prev.status))) {
      for (const r of S.rules.filter((x) => x.enabled && x.productId === o.productId && (!x.retailerIds.length || x.retailerIds.includes(o.retailerId)))) {
        const d = haversineKm(r.lat, r.lon, st.lat, st.lon);
        if (d <= r.maxDistanceKm) notify(r, { productId: o.productId, retailerId: o.retailerId, storeId: st.id, status: o.status, price: o.price, url: null, where: `${st.name} (${d.toFixed(1).replace('.', ',')} km)`, distanceKm: d });
      }
    }
    res = { ok: true };
  } else if (path === '/api/alerts' && method === 'GET') {
    res = { rules: S.rules.map((r) => ({ ...r, productName: productById(r.productId)?.name, productImage: productById(r.productId)?.imageUrl ?? null })) };
  } else if (path === '/api/alerts' && method === 'POST') {
    const r: Rule = { id: S.seq++, productId: body.productId, retailerIds: body.retailerIds ?? [], maxDistanceKm: body.maxDistanceKm, lat: body.lat, lon: body.lon, includeOnline: body.includeOnline ?? true, enabled: true, createdAt: new Date().toISOString() };
    S.rules.unshift(r);
    if (!S.favorites.includes(r.productId)) S.favorites.unshift(r.productId);
    res = { id: r.id };
  } else if (m(/^\/api\/alerts\/(\d+)$/)) {
    const id = Number(m(/^\/api\/alerts\/(\d+)$/)![1]);
    if (method === 'DELETE') S.rules = S.rules.filter((r) => r.id !== id);
    else S.rules = S.rules.map((r) => (r.id === id ? { ...r, ...body } : r));
    res = { ok: true };
  } else if (path === '/api/notifications') {
    if (method === 'DELETE') S.notifs = [];
    res = {
      unread: S.notifs.filter((n) => !n.readAt).length,
      items: S.notifs.map((n) => ({ ...n, productImage: productById(n.productId)?.imageUrl ?? null, retailerName: rById(n.retailerId)?.name ?? n.retailerId, storeName: n.storeId ? getStore(n.storeId)?.name ?? null : null, isDemo: false })),
    };
  } else if (path === '/api/notifications/read') {
    S.notifs = S.notifs.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }));
    res = { ok: true };
  } else if (path === '/api/connectors') {
    res = {
      connectors: (bundled.connectors as { id: string }[]).filter((c) => c.id !== 'tcgdex'),
      runs: snap.generatedAt ? [{ id: 1, connector_id: 'product-page (GitHub Actions)', started_at: snap.generatedAt, ok: 1, checked: snap.links.length, errors: snap.links.filter((l) => l.lastError).length, message: null }] : [],
      stats: {
        links: { n: snap.links.length, enabled: snap.links.length, errors: snap.links.filter((l) => l.lastError).length },
        stores: { n: new Set([...Object.keys(storeCache.stores), ...staticStores.keys()]).size },
        reports: { n: S.reports.length },
        tcgdexLastSync: null,
      },
      config: { checkIntervalMin: 30, perHostDelaySec: 5, httpCacheTtlMin: 15 },
    };
  } else if (path === '/api/geocode') {
    const r = await fetch(`${NOMINATIM}/search?format=jsonv2&limit=6&accept-language=fr&countrycodes=fr,be,ch,lu,mc&q=${encodeURIComponent(p.get('q') ?? '')}`);
    if (!r.ok) throw new LocalError('Recherche de ville indisponible', 502);
    const arr = (await r.json()) as { display_name: string; lat: string; lon: string; type: string }[];
    res = { results: arr.map((x) => ({ label: x.display_name, lat: Number(x.lat), lon: Number(x.lon), type: x.type })) };
  } else if (path === '/api/reverse') {
    const r = await fetch(`${NOMINATIM}/reverse?format=jsonv2&zoom=10&accept-language=fr&lat=${Number(p.get('lat')).toFixed(3)}&lon=${Number(p.get('lon')).toFixed(3)}`);
    if (!r.ok) throw new LocalError('Géocodage indisponible', 502);
    const j = (await r.json()) as { address?: Record<string, string>; display_name?: string };
    const a = j.address ?? {};
    res = { label: a.city ?? a.town ?? a.village ?? a.municipality ?? null };
  } else if (path === '/api/demo') {
    throw new LocalError("La version gratuite n'a pas de mode démo : elle n'affiche que des données réelles.");
  } else throw new LocalError('Route inconnue', 404);

  if (method !== 'GET') save();
  return res;
}

/** Rafraîchit l'instantané régulièrement pendant que l'app est ouverte (détection des retours en stock en ligne). */
export function startLocalPolling() {
  loadSnapshot(true);
  setInterval(() => loadSnapshot(true), 10 * 60_000);
}

export const GITHUB_REPO: string = import.meta.env.VITE_GITHUB_REPO ?? '';
export const snapshotInfo = () => ({ generatedAt: snap.generatedAt, links: snap.links.length });
