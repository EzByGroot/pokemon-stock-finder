import type { DB } from '../db/index.js';
import { nowIso, getSetting } from '../db/index.js';
import { guessCategory, slugify } from './categories.js';
import { retailerForUrl, getRetailer } from '../retailers/index.js';
import type { PoliteHttp } from '../lib/http.js';
import { checkProductLink, type LinkRow } from '../connectors/product-page.js';
import { parseProductPage } from '../connectors/structured-data.js';
import { matchesQuery } from '../stock/query.js';

export interface ProductRow {
  id: string;
  name: string;
  category: string;
  set_id: string | null;
  set_name: string | null;
  image_url: string | null;
  ean: string | null;
  release_date: string | null;
  source: string;
  is_demo: number;
  created_at: string;
}

export function serializeProduct<E extends Record<string, unknown> = Record<string, never>>(p: ProductRow, extra: E = {} as E) {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    setId: p.set_id,
    setName: p.set_name,
    imageUrl: p.image_url,
    ean: p.ean,
    releaseDate: p.release_date,
    source: p.source,
    isDemo: !!p.is_demo,
    ...extra,
  };
}

export function listProductRows(db: DB, opts: { q?: string; category?: string[] } = {}): ProductRow[] {
  const demo = getSetting(db, 'demoMode', false);
  const rows = db.prepare(`SELECT * FROM products ${demo ? '' : 'WHERE is_demo = 0'} ORDER BY release_date DESC, name`).all() as ProductRow[];
  return rows.filter((p) => matchesQuery(`${p.name} ${p.set_name ?? ''}`, opts.q)).filter((p) => !opts.category?.length || opts.category.includes(p.category));
}

export function getProduct(db: DB, id: string): ProductRow | undefined {
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
}

export function createProduct(
  db: DB,
  input: { name: string; category?: string; setId?: string | null; imageUrl?: string | null; ean?: string | null; source?: string; isDemo?: boolean },
): ProductRow {
  const base = slugify(input.name) || 'produit';
  let id = base;
  for (let i = 2; getProduct(db, id); i++) id = `${base}-${i}`;
  const set = input.setId ? (db.prepare('SELECT * FROM sets WHERE id = ?').get(input.setId) as { name: string; logo_url: string | null; release_date: string | null } | undefined) : undefined;
  db.prepare(
    `INSERT INTO products(id, name, category, set_id, set_name, image_url, ean, release_date, source, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    input.category ?? guessCategory(input.name),
    input.setId ?? null,
    set?.name ?? null,
    input.imageUrl ?? set?.logo_url ?? null,
    input.ean ?? null,
    set?.release_date ?? null,
    input.source ?? 'user',
    input.isDemo ? 1 : 0,
    nowIso(),
  );
  return getProduct(db, id)!;
}

export function serializeLink(l: LinkRow & { last_status?: string | null; last_error?: string | null }) {
  const r = getRetailer(l.retailer_id);
  return {
    id: l.id,
    productId: l.product_id,
    retailerId: l.retailer_id,
    retailerName: r?.name ?? l.retailer_id,
    url: l.url,
    enabled: !!l.enabled,
    lastCheckedAt: l.last_checked_at,
    lastStatus: l.last_status ?? null,
    lastError: l.last_error ?? null,
    isDemo: !!l.is_demo,
  };
}

/**
 * Ajoute une page produit à surveiller. Si aucun produit n'est indiqué, la page est
 * lue pour identifier (ou créer) le produit à partir de son nom publié.
 */
export async function addProductLink(db: DB, http: PoliteHttp, input: { url: string; productId?: string }) {
  const url = new URL(input.url).toString();
  const retailer = retailerForUrl(url);
  const existing = db.prepare('SELECT * FROM product_links WHERE url = ?').get(url) as LinkRow | undefined;
  if (existing) return { link: existing, created: false, check: await checkProductLink(db, http, existing, { bypassCache: true }) };

  let productId = input.productId;
  if (!productId) {
    const res = await http.get(url);
    const parsed = parseProductPage(res.body);
    if (!parsed.name) throw new Error("Impossible d'identifier le produit sur cette page : choisissez un produit du catalogue.");
    const match = listProductRows(db).find((p) => slugify(p.name) === slugify(parsed.name!));
    productId = match?.id ?? createProduct(db, { name: parsed.name, imageUrl: parsed.image ?? null, ean: parsed.ean ?? null, source: 'discovered' }).id;
  } else if (!getProduct(db, productId)) {
    throw new Error('Produit introuvable');
  }
  const r = db
    .prepare('INSERT INTO product_links(product_id, retailer_id, url, created_at) VALUES (?, ?, ?, ?)')
    .run(productId, retailer.id, url, nowIso());
  const link = db.prepare('SELECT * FROM product_links WHERE id = ?').get(r.lastInsertRowid) as LinkRow;
  const check = await checkProductLink(db, http, link);
  return { link, created: true, check };
}
