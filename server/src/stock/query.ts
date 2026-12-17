import type { DB } from '../db/index.js';
import { getSetting } from '../db/index.js';
import { getRetailer } from '../retailers/index.js';
import { haversineKm } from '../lib/geo.js';
import { serializeStore, type StoreRow } from '../stores/service.js';
import type { StockStatus } from '../connectors/types.js';

export interface StockQuery {
  lat?: number;
  lon?: number;
  radiusKm?: number;
  q?: string;
  category?: string[];
  retailers?: string[];
  productId?: string;
  storeId?: string;
  minPrice?: number;
  maxPrice?: number;
  onlyAvailable?: boolean;
  includeOnline?: boolean;
  sort?: 'distance' | 'price' | 'availability' | 'recent';
  limit?: number;
}

export const STATUS_RANK: Record<StockStatus, number> = { in_stock: 0, limited: 1, unknown: 2, out_of_stock: 3 };

export function normalize(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function matchesQuery(name: string, q?: string) {
  if (!q) return true;
  const hay = normalize(name);
  return normalize(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

interface Row {
  product_id: string;
  retailer_id: string;
  scope: 'store' | 'online';
  store_id: string | null;
  status: StockStatus;
  price: number | null;
  currency: string | null;
  url: string | null;
  source: string;
  note: string | null;
  is_demo: number;
  checked_at: string;
  p_name: string;
  p_category: string;
  p_image: string | null;
  p_set_name: string | null;
  p_is_demo: number;
}

/** Recherche dans les derniers états de stock connus, avec filtres et tri. */
export function queryStock(db: DB, q: StockQuery) {
  const demo = getSetting(db, 'demoMode', false);
  const where: string[] = [];
  const params: unknown[] = [];
  if (!demo) where.push('sc.is_demo = 0 AND p.is_demo = 0');
  if (q.productId) {
    where.push('sc.product_id = ?');
    params.push(q.productId);
  }
  if (q.storeId) {
    where.push('sc.store_id = ?');
    params.push(q.storeId);
  }
  if (q.category?.length) {
    where.push(`p.category IN (${q.category.map(() => '?').join(',')})`);
    params.push(...q.category);
  }
  if (q.retailers?.length) {
    where.push(`sc.retailer_id IN (${q.retailers.map(() => '?').join(',')})`);
    params.push(...q.retailers);
  }
  if (q.includeOnline === false) where.push("sc.scope = 'store'");
  const rows = db
    .prepare(
      `SELECT sc.*, p.name AS p_name, p.category AS p_category, p.image_url AS p_image, p.set_name AS p_set_name, p.is_demo AS p_is_demo
       FROM stock_current sc JOIN products p ON p.id = sc.product_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`,
    )
    .all(...params) as Row[];

  const storeIds = [...new Set(rows.map((r) => r.store_id).filter(Boolean))] as string[];
  const stores = new Map<string, StoreRow>();
  if (storeIds.length) {
    const stmt = db.prepare('SELECT * FROM stores WHERE id = ?');
    for (const id of storeIds) {
      const s = stmt.get(id) as StoreRow | undefined;
      if (s) stores.set(id, s);
    }
  }

  const hasCenter = q.lat != null && q.lon != null;
  let items = rows
    .map((r) => {
      const store = r.store_id ? stores.get(r.store_id) : undefined;
      const distanceKm = store && hasCenter ? haversineKm(q.lat!, q.lon!, store.lat, store.lon) : null;
      const retailer = getRetailer(r.retailer_id);
      return {
        product: { id: r.product_id, name: r.p_name, category: r.p_category, imageUrl: r.p_image, setName: r.p_set_name },
        retailer: { id: r.retailer_id, name: retailer?.name ?? r.retailer_id, color: retailer?.color ?? '#64748b' },
        store: store ? serializeStore({ ...store, distanceKm: distanceKm ?? undefined }) : null,
        scope: r.scope,
        status: r.status,
        price: r.price,
        currency: r.currency ?? 'EUR',
        url: r.url ?? (store?.website || null),
        source: r.source,
        note: r.note,
        isDemo: !!(r.is_demo || r.p_is_demo),
        checkedAt: r.checked_at,
        distanceKm: distanceKm != null ? Math.round(distanceKm * 10) / 10 : null,
      };
    })
    .filter((it) => it.scope === 'online' || it.store) // magasin supprimé → ignoré
    .filter((it) => it.scope === 'online' || !hasCenter || q.radiusKm == null || (it.distanceKm ?? Infinity) <= q.radiusKm)
    .filter((it) => matchesQuery(it.product.name, q.q))
    .filter((it) => q.minPrice == null || (it.price != null && it.price >= q.minPrice))
    .filter((it) => q.maxPrice == null || (it.price != null && it.price <= q.maxPrice))
    .filter((it) => !q.onlyAvailable || it.status === 'in_stock' || it.status === 'limited');

  const sort = q.sort ?? 'distance';
  const byDistance = (a: (typeof items)[number], b: (typeof items)[number]) =>
    (a.distanceKm ?? (a.scope === 'online' ? 9e9 : 9e8)) - (b.distanceKm ?? (b.scope === 'online' ? 9e9 : 9e8));
  const byPrice = (a: (typeof items)[number], b: (typeof items)[number]) => (a.price ?? Infinity) - (b.price ?? Infinity);
  const byStatus = (a: (typeof items)[number], b: (typeof items)[number]) => STATUS_RANK[a.status] - STATUS_RANK[b.status];
  items.sort((a, b) => {
    if (sort === 'price') return byPrice(a, b) || byStatus(a, b) || byDistance(a, b);
    if (sort === 'availability') return byStatus(a, b) || byDistance(a, b) || byPrice(a, b);
    if (sort === 'recent') return b.checkedAt.localeCompare(a.checkedAt);
    return byDistance(a, b) || byStatus(a, b) || byPrice(a, b);
  });
  if (q.limit) items = items.slice(0, q.limit);
  return items;
}

export type StockItem = ReturnType<typeof queryStock>[number];

export interface ProductSummary {
  inStock: number;
  limited: number;
  outOfStock: number;
  unknown: number;
  minPrice: number | null;
  best: StockStatus;
  lastCheckedAt: string | null;
  nearestKm: number | null;
}

/** Résumé par produit (meilleur statut, nombre de magasins en stock, prix mini). */
export function summarize(items: StockItem[]) {
  const by = new Map<string, ProductSummary>();
  for (const it of items) {
    const s: ProductSummary = by.get(it.product.id) ?? { inStock: 0, limited: 0, outOfStock: 0, unknown: 0, minPrice: null, best: 'unknown', lastCheckedAt: null, nearestKm: null };
    if (it.status === 'in_stock') s.inStock++;
    else if (it.status === 'limited') s.limited++;
    else if (it.status === 'out_of_stock') s.outOfStock++;
    else s.unknown++;
    const available = it.status === 'in_stock' || it.status === 'limited';
    if (available && it.price != null) s.minPrice = s.minPrice == null ? it.price : Math.min(s.minPrice, it.price);
    if (!s.lastCheckedAt || it.checkedAt > s.lastCheckedAt) s.lastCheckedAt = it.checkedAt;
    if (available && it.distanceKm != null) s.nearestKm = s.nearestKm == null ? it.distanceKm : Math.min(s.nearestKm, it.distanceKm);
    s.best = s.inStock ? 'in_stock' : s.limited ? 'limited' : s.outOfStock ? 'out_of_stock' : 'unknown';
    by.set(it.product.id, s);
  }
  return by;
}
