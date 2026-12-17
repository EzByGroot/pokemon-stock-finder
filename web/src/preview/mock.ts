/**
 * APERÇU SANS SERVEUR — toutes les données de stock sont FICTIVES (marquées DÉMO).
 * Reproduit l'API du serveur dans le navigateur pour pouvoir essayer l'interface
 * sans installation. Les vraies sources (OpenStreetMap, pages produits, push)
 * nécessitent le serveur.
 */
import raw from './data.json';
import type { StockStatus } from '../lib/types';

type Obs = { productId: string; retailerId: string; storeId: string; status: StockStatus; price: number | null; source: string; note: string | null; checkedAt: string };
type MStore = { id: string; retailerId: string; name: string; address: string; lat: number; lon: number };
type Rule = { id: number; productId: string; retailerIds: string[]; maxDistanceKm: number; lat: number; lon: number; includeOnline: boolean; enabled: boolean; createdAt: string };
type Notif = { id: number; ruleId: number; productId: string; retailerId: string; storeId: string; status: StockStatus; price: number | null; title: string; body: string; distanceKm: number; createdAt: string; readAt: string | null };
interface State {
  center: { lat: number; lon: number } | null;
  stores: MStore[];
  obs: Obs[];
  rules: Rule[];
  notifs: Notif[];
  favorites: string[];
  notificationsEnabled: boolean;
  seq: number;
}

const KEY = 'psf.preview.v1';
const products = (raw.products as { id: string; name: string; category: string; setName: string | null; releaseDate: string | null }[]).map((p) => ({ ...p, imageUrl: null as string | null }));
const retailers = raw.retailers as { id: string; name: string; color: string }[];
const rById = (id: string) => retailers.find((r) => r.id === id);

let S: State = (() => {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return JSON.parse(s) as State;
  } catch {
    /* stockage indisponible */
  }
  return { center: null, stores: [], obs: [], rules: [], notifs: [], favorites: [], notificationsEnabled: true, seq: 1 };
})();
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch {
    /* ignoré */
  }
};

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(x)));
}

const DEMO: [string, string, number, number][] = [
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
  ['lagranderecre', 'La Grande Récré', -0.09, 0.2],
  ['micromania', 'Micromania-Zing', 0.5, -0.4],
  ['cultura', 'Cultura', -0.6, 0.55],
  ['leclerc', 'E.Leclerc', 0.9, 0.8],
];
const STATUSES: StockStatus[] = ['in_stock', 'limited', 'out_of_stock', 'unknown'];
const BASE: Record<string, number> = { etb: 54.99, display: 179.99, booster: 5.99, bundle: 34.99, premium: 69.99, upc: 129.99, collection: 39.99, coffret: 29.99, pokebox: 24.99 };

function prng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

/** (Re)génère des magasins et stocks fictifs autour d'un point. */
function seedAround(lat: number, lon: number) {
  const rnd = prng(Math.round(Math.abs(lat * 1000 + lon * 100)) + 42);
  S.center = { lat, lon };
  S.stores = DEMO.map(([retailerId, label, dLat, dLon], i) => ({
    id: `demo:${retailerId}:${i}:${lat.toFixed(2)},${lon.toFixed(2)}`,
    retailerId,
    name: `[DÉMO] ${label}`,
    address: 'Adresse fictive (démonstration)',
    lat: lat + dLat,
    lon: lon + dLon,
  }));
  const keep = S.obs.filter((o) => o.source === 'user-report' && S.stores.some((s) => s.id === o.storeId));
  S.obs = keep;
  const now = Date.now();
  const recent = products.slice(0, 16);
  for (const s of S.stores)
    for (const p of recent) {
      if (rnd() < 0.5) continue;
      const status = STATUSES[Math.floor(rnd() * 4)];
      S.obs.push({
        productId: p.id,
        retailerId: s.retailerId,
        storeId: s.id,
        status,
        price: status === 'unknown' ? null : Math.round((BASE[p.category] ?? 30) * (0.95 + rnd() * 0.2) * 100) / 100,
        source: 'demo',
        note: 'Donnée fictive de démonstration',
        checkedAt: new Date(now - Math.floor(rnd() * 36) * 3600_000 - Math.floor(rnd() * 59) * 60_000).toISOString(),
      });
    }
  save();
}

function ensureArea(lat: number, lon: number) {
  if (!S.center || km(S.center, { lat, lon }) > 40) seedAround(lat, lon);
}

function serStore(s: MStore, c?: { lat: number; lon: number }) {
  const r = rById(s.retailerId);
  return {
    id: s.id,
    retailerId: s.retailerId,
    retailerName: r?.name ?? s.retailerId,
    retailerColor: r?.color ?? '#64748b',
    name: s.name,
    address: s.address,
    lat: s.lat,
    lon: s.lon,
    website: null,
    phone: null,
    openingHours: null,
    source: 'demo',
    isDemo: true,
    distanceKm: c ? Math.round(km(c, s) * 10) / 10 : undefined,
  };
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const matches = (name: string, q?: string | null) => !q || norm(q).split(/\s+/).filter(Boolean).every((w) => norm(name).includes(w));
const RANK: Record<StockStatus, number> = { in_stock: 0, limited: 1, unknown: 2, out_of_stock: 3 };

function query(p: URLSearchParams, extra: { productId?: string; storeId?: string } = {}) {
  const lat = p.get('lat') ? Number(p.get('lat')) : undefined;
  const lon = p.get('lon') ? Number(p.get('lon')) : undefined;
  const radius = p.get('radius') ? Number(p.get('radius')) : undefined;
  const cats = p.get('category')?.split(',').filter(Boolean) ?? [];
  const rets = p.get('retailers')?.split(',').filter(Boolean) ?? [];
  const minP = p.get('minPrice') ? Number(p.get('minPrice')) : undefined;
  const maxP = p.get('maxPrice') ? Number(p.get('maxPrice')) : undefined;
  const only = p.get('onlyAvailable') === '1';
  const pid = extra.productId ?? p.get('productId');
  const c = lat != null && lon != null ? { lat, lon } : undefined;
  let items = S.obs
    .filter((o) => (!pid || o.productId === pid) && (!extra.storeId || o.storeId === extra.storeId) && (!rets.length || rets.includes(o.retailerId)))
    .map((o) => {
      const prod = products.find((x) => x.id === o.productId)!;
      const store = S.stores.find((s) => s.id === o.storeId);
      const r = rById(o.retailerId);
      const d = store && c ? Math.round(km(c, store) * 10) / 10 : null;
      return {
        product: { id: prod?.id, name: prod?.name ?? o.productId, category: prod?.category ?? 'autre', imageUrl: null, setName: prod?.setName ?? null },
        retailer: { id: o.retailerId, name: r?.name ?? o.retailerId, color: r?.color ?? '#64748b' },
        store: store ? serStore(store, c) : null,
        scope: 'store' as const,
        status: o.status,
        price: o.price,
        currency: 'EUR',
        url: null,
        source: o.source,
        note: o.note,
        isDemo: true,
        checkedAt: o.checkedAt,
        distanceKm: d,
      };
    })
    .filter((it) => it.store && it.product.id)
    .filter((it) => !c || radius == null || (it.distanceKm ?? 1e9) <= radius)
    .filter((it) => !cats.length || cats.includes(it.product.category))
    .filter((it) => matches(it.product.name, p.get('q')))
    .filter((it) => minP == null || (it.price != null && it.price >= minP))
    .filter((it) => maxP == null || (it.price != null && it.price <= maxP))
    .filter((it) => !only || it.status === 'in_stock' || it.status === 'limited');
  const sort = p.get('sort') ?? 'distance';
  const dist = (a: (typeof items)[number], b: (typeof items)[number]) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9);
  const price = (a: (typeof items)[number], b: (typeof items)[number]) => (a.price ?? 1e9) - (b.price ?? 1e9);
  const stat = (a: (typeof items)[number], b: (typeof items)[number]) => RANK[a.status] - RANK[b.status];
  items.sort((a, b) =>
    sort === 'price' ? price(a, b) || stat(a, b) : sort === 'availability' ? stat(a, b) || dist(a, b) : sort === 'recent' ? b.checkedAt.localeCompare(a.checkedAt) : dist(a, b) || stat(a, b),
  );
  items = items.slice(0, 300);
  return items;
}
type Item = ReturnType<typeof query>[number];

function summarize(items: Item[]) {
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

/** Villes (coordonnées publiques) pour la recherche de ville de l'aperçu. */
const CITIES: [string, number, number][] = [
  ['Paris', 48.8566, 2.3522], ['Marseille', 43.2965, 5.3698], ['Lyon', 45.764, 4.8357], ['Toulouse', 43.6047, 1.4442], ['Nice', 43.7102, 7.262],
  ['Nantes', 47.2184, -1.5536], ['Montpellier', 43.6119, 3.8772], ['Strasbourg', 48.5734, 7.7521], ['Bordeaux', 44.8378, -0.5792], ['Lille', 50.6292, 3.0573],
  ['Rennes', 48.1173, -1.6778], ['Reims', 49.2583, 4.0317], ['Toulon', 43.1242, 5.928], ['Saint-Étienne', 45.4397, 4.3872], ['Le Havre', 49.4944, 0.1079],
  ['Grenoble', 45.1885, 5.7245], ['Dijon', 47.322, 5.0415], ['Angers', 47.4784, -0.5632], ['Nîmes', 43.8367, 4.3601], ['Clermont-Ferrand', 45.7772, 3.087],
  ['Le Mans', 48.0061, 0.1996], ['Aix-en-Provence', 43.5297, 5.4474], ['Brest', 48.3904, -4.4861], ['Tours', 47.3941, 0.6848], ['Amiens', 49.8941, 2.2958],
  ['Limoges', 45.8336, 1.2611], ['Perpignan', 42.6887, 2.8948], ['Metz', 49.1193, 6.1757], ['Besançon', 47.2378, 6.0241], ['Orléans', 47.9029, 1.9093],
  ['Rouen', 49.4432, 1.0999], ['Caen', 49.1829, -0.3707], ['Nancy', 48.6921, 6.1844], ['Bruxelles', 50.8503, 4.3517], ['Genève', 46.2044, 6.1432],
];

class MockError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function evaluate(o: Obs, prev: StockStatus | null) {
  if (!(o.status === 'in_stock' || o.status === 'limited')) return;
  if (prev === 'in_stock' || prev === 'limited') return;
  const store = S.stores.find((s) => s.id === o.storeId)!;
  const prod = products.find((p) => p.id === o.productId);
  for (const r of S.rules.filter((x) => x.enabled && x.productId === o.productId)) {
    if (r.retailerIds.length && !r.retailerIds.includes(o.retailerId)) continue;
    const d = km(r, store);
    if (d > r.maxDistanceKm) continue;
    S.notifs.unshift({
      id: S.seq++,
      ruleId: r.id,
      productId: o.productId,
      retailerId: o.retailerId,
      storeId: o.storeId,
      status: o.status,
      price: o.price,
      title: `[DÉMO] ${o.status === 'limited' ? 'Stock limité' : 'En stock'} : ${prod?.name}`,
      body: `${store.name} (${d.toFixed(1).replace('.', ',')} km)${o.price != null ? ` · ${o.price.toFixed(2).replace('.', ',')} €` : ''}`,
      distanceKm: d,
      createdAt: new Date().toISOString(),
      readAt: null,
    });
  }
}

export async function mockRequest(method: string, url: string, body?: any): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120)); // petite latence réaliste
  const u = new URL(url, 'https://apercu.local');
  const p = u.searchParams;
  const path = u.pathname;
  const m = (re: RegExp) => path.match(re);
  let res: unknown;

  if (path === '/api/settings') res = method === 'GET' ? { demoMode: true, notificationsEnabled: S.notificationsEnabled } : ((S.notificationsEnabled = body.notificationsEnabled ?? S.notificationsEnabled), { ok: true });
  else if (path === '/api/retailers') res = raw.retailers;
  else if (path === '/api/categories') res = raw.categories;
  else if (path === '/api/sets') res = raw.sets;
  else if (path === '/api/favorites') res = { productIds: S.favorites };
  else if (m(/^\/api\/favorites\/(.+)$/)) {
    const id = decodeURIComponent(m(/^\/api\/favorites\/(.+)$/)![1]);
    S.favorites = S.favorites.filter((f) => f !== id);
    if (method === 'PUT') S.favorites.unshift(id);
    res = { ok: true };
  } else if (path === '/api/summary' || path === '/api/stores') {
    const lat = Number(p.get('lat')), lon = Number(p.get('lon')), radius = Number(p.get('radius') ?? 20);
    ensureArea(lat, lon);
    const c = { lat, lon };
    const rets = p.get('retailers')?.split(',').filter(Boolean) ?? [];
    const stores = S.stores.filter((s) => km(c, s) <= radius && (!rets.length || rets.includes(s.retailerId))).sort((a, b) => km(c, a) - km(c, b));
    const items = query(p);
    if (path === '/api/stores') {
      res = {
        coverage: { status: 'ok' },
        count: stores.length,
        stores: stores.map((s) => {
          const its = items.filter((i) => i.store?.id === s.id);
          const st = its.length
            ? {
                inStock: its.filter((i) => i.status === 'in_stock').length,
                limited: its.filter((i) => i.status === 'limited').length,
                outOfStock: its.filter((i) => i.status === 'out_of_stock').length,
                unknown: its.filter((i) => i.status === 'unknown').length,
                lastCheckedAt: its.map((i) => i.checkedAt).sort().pop() ?? null,
              }
            : null;
          return { ...serStore(s, c), stock: st };
        }),
      };
    } else {
      const av = items.filter((i) => i.status === 'in_stock' || i.status === 'limited');
      const counts = new Map<string, number>();
      stores.forEach((s) => counts.set(s.retailerId, (counts.get(s.retailerId) ?? 0) + 1));
      res = {
        coverage: { status: 'ok' },
        storesCount: stores.length,
        retailersNearby: [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
        productsAvailable: [...summarize(items).values()].filter((s) => s.inStock || s.limited).length,
        offersAvailable: av.length,
        storesWithStock: new Set(av.map((a) => a.store!.id)).size,
        latestAvailable: [...av].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt)).slice(0, 12),
        nearestAvailable: av.slice(0, 8),
        demoMode: true,
        lastCheckAt: items.map((i) => i.checkedAt).sort().pop() ?? null,
      };
    }
  } else if (m(/^\/api\/stores\/(.+)$/)) {
    const id = decodeURIComponent(m(/^\/api\/stores\/(.+)$/)![1]);
    const s = S.stores.find((x) => x.id === id);
    if (!s) throw new MockError('Magasin introuvable', 404);
    p.set('sort', 'availability');
    res = { store: serStore(s), items: query(p, { storeId: id }) };
  } else if (path === '/api/stock') {
    const items = query(p);
    res = { count: items.length, items };
  } else if (path === '/api/products' && method === 'GET') {
    const items = query(new URLSearchParams({ ...(p.get('lat') ? { lat: p.get('lat')!, lon: p.get('lon')!, radius: p.get('radius') ?? '20' } : {}), ...(p.get('retailers') ? { retailers: p.get('retailers')! } : {}) }));
    const sums = summarize(items);
    const cats = p.get('category')?.split(',').filter(Boolean) ?? [];
    const minP = p.get('minPrice') ? Number(p.get('minPrice')) : null;
    const maxP = p.get('maxPrice') ? Number(p.get('maxPrice')) : null;
    let list = products
      .filter((x) => matches(`${x.name} ${x.setName ?? ''}`, p.get('q')) && (!cats.length || cats.includes(x.category)))
      .map((x) => ({ ...x, setId: null, ean: null, source: 'catalog', isDemo: false, summary: sums.get(x.id) ?? null, favorite: S.favorites.includes(x.id) }))
      .filter((x) => p.get('onlyAvailable') !== '1' || (x.summary && (x.summary.inStock || x.summary.limited)))
      .filter((x) => minP == null || (x.summary?.minPrice != null && x.summary.minPrice >= minP))
      .filter((x) => maxP == null || (x.summary?.minPrice != null && x.summary.minPrice <= maxP));
    const sort = p.get('sort');
    if (sort === 'price') list.sort((a, b) => (a.summary?.minPrice ?? 1e9) - (b.summary?.minPrice ?? 1e9));
    else if (sort === 'availability') list.sort((a, b) => RANK[a.summary?.best ?? 'unknown'] - RANK[b.summary?.best ?? 'unknown']);
    else if (sort === 'distance') list.sort((a, b) => (a.summary?.nearestKm ?? 1e9) - (b.summary?.nearestKm ?? 1e9));
    res = { count: list.length, products: list };
  } else if (m(/^\/api\/products\/(.+)$/)) {
    const id = decodeURIComponent(m(/^\/api\/products\/(.+)$/)![1]);
    const prod = products.find((x) => x.id === id);
    if (!prod) throw new MockError('Produit introuvable', 404);
    const items = query(p, { productId: id });
    res = { product: { ...prod, setId: null, ean: null, source: 'catalog', isDemo: false, favorite: S.favorites.includes(id) }, items, summary: summarize(items).get(id) ?? null, links: [] };
  } else if (path === '/api/products' && method === 'POST') {
    throw new MockError("Ajout de produit indisponible dans l'aperçu : il nécessite le serveur.");
  } else if (path === '/api/links') {
    throw new MockError("Surveillance de pages produits indisponible dans l'aperçu : le navigateur ne peut pas lire les sites des enseignes. Installez le serveur pour l'utiliser.");
  } else if (path === '/api/reports') {
    const store = S.stores.find((s) => s.id === body.storeId);
    if (!store) throw new MockError('Magasin introuvable', 404);
    const prev = S.obs.find((o) => o.productId === body.productId && o.storeId === body.storeId);
    const o: Obs = { productId: body.productId, retailerId: store.retailerId, storeId: store.id, status: body.status, price: body.price ?? prev?.price ?? null, source: 'user-report', note: body.note ?? null, checkedAt: new Date().toISOString() };
    S.obs = S.obs.filter((x) => x !== prev);
    S.obs.push(o);
    evaluate(o, prev && prev.status !== 'unknown' ? prev.status : null);
    res = { ok: true };
  } else if (path === '/api/alerts' && method === 'GET') {
    res = { rules: S.rules.map((r) => ({ ...r, productName: products.find((x) => x.id === r.productId)?.name, productImage: null })) };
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
  } else if (path === '/api/notifications' && method === 'GET') {
    res = {
      unread: S.notifs.filter((n) => !n.readAt).length,
      items: S.notifs.map((n) => ({ ...n, productImage: null, retailerName: rById(n.retailerId)?.name, storeName: S.stores.find((s) => s.id === n.storeId)?.name ?? null, url: null, isDemo: true })),
    };
  } else if (path === '/api/notifications/read') {
    S.notifs = S.notifs.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }));
    res = { ok: true };
  } else if (path === '/api/connectors') {
    res = { connectors: raw.connectors, runs: [], stats: { links: { n: 0, enabled: 0, errors: 0 }, stores: { n: 0 }, reports: { n: S.obs.filter((o) => o.source === 'user-report').length }, tcgdexLastSync: null }, config: { checkIntervalMin: 30, perHostDelaySec: 10, httpCacheTtlMin: 15 } };
  } else if (path === '/api/demo') {
    if (method === 'POST' && body?.lat != null) seedAround(body.lat, body.lon);
    else if (method === 'DELETE') throw new MockError("L'aperçu fonctionne uniquement en mode démo : sans serveur, il n'y a pas de vraies données.");
    res = { ok: true };
  } else if (path === '/api/geocode') {
    const q = norm(p.get('q') ?? '');
    res = { results: CITIES.filter(([n]) => norm(n).includes(q)).slice(0, 6).map(([n, lat, lon]) => ({ label: `${n}, France`, lat, lon, type: 'city' })) };
  } else if (path === '/api/reverse') {
    const c = { lat: Number(p.get('lat')), lon: Number(p.get('lon')) };
    const best = [...CITIES].sort((a, b) => km(c, { lat: a[1], lon: a[2] }) - km(c, { lat: b[1], lon: b[2] }))[0];
    res = { label: km(c, { lat: best[1], lon: best[2] }) < 25 ? best[0] : null };
  } else if (path.startsWith('/api/push')) {
    throw new MockError("Notifications push indisponibles dans l'aperçu : elles nécessitent le serveur et un site en HTTPS.");
  } else throw new MockError('Route inconnue', 404);

  if (method !== 'GET') save();
  return JSON.parse(JSON.stringify(res));
}

export { MockError };
