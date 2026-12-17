import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import { HttpError, type PoliteHttp } from '../lib/http.js';
import { parseProductPage, type ParsedProductPage } from './structured-data.js';
import { recordObservation } from '../stock/record.js';
import { config } from '../config.js';
import { log } from '../lib/log.js';
import type { ConnectorInfo, StockStatus } from './types.js';

export const productPageConnectorInfo: ConnectorInfo = {
  id: 'product-page',
  name: 'Pages produits (données structurées schema.org)',
  kind: 'online',
  status: 'active',
  description:
    "Lit la disponibilité et le prix publiés dans les données structurées (JSON-LD, microdonnées, Open Graph) des pages produits surveillées. Fonctionne pour toute enseigne dont le site publie ces données et n'interdit pas l'accès (robots.txt, anti-robot). En cas de refus : « Stock inconnu », jamais de supposition.",
};

export interface LinkRow {
  id: number;
  product_id: string;
  retailer_id: string;
  url: string;
  enabled: number;
  last_checked_at: string | null;
  is_demo: number;
}

export interface CheckResult {
  linkId: number;
  ok: boolean;
  status: StockStatus;
  parsed?: ParsedProductPage;
  error?: string;
  fromCache?: boolean;
}

export async function checkProductLink(db: DB, http: PoliteHttp, link: LinkRow, opts: { bypassCache?: boolean } = {}): Promise<CheckResult> {
  const now = nowIso();
  try {
    const res = await http.get(link.url, { bypassCache: opts.bypassCache });
    const parsed = parseProductPage(res.body);
    recordObservation(db, {
      productId: link.product_id,
      retailerId: link.retailer_id,
      storeId: null,
      scope: 'online',
      status: parsed.status,
      price: parsed.price ?? null,
      currency: parsed.currency ?? 'EUR',
      url: link.url,
      source: `product-page:${parsed.method}`,
      note: parsed.note ?? null,
    });
    // Complète la fiche produit (photo officielle de l'enseigne, EAN) si absente.
    if (parsed.image) {
      db.prepare(
        `UPDATE products SET image_url = ? WHERE id = ? AND (image_url IS NULL OR image_url LIKE 'https://assets.tcgdex.net/%')`,
      ).run(absolutize(parsed.image, link.url), link.product_id);
    }
    if (parsed.ean) db.prepare('UPDATE products SET ean = COALESCE(ean, ?) WHERE id = ?').run(String(parsed.ean), link.product_id);
    db.prepare('UPDATE product_links SET last_checked_at = ?, last_status = ?, last_error = NULL WHERE id = ?').run(now, parsed.status, link.id);
    return { linkId: link.id, ok: true, status: parsed.status, parsed, fromCache: res.fromCache };
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : `Erreur : ${(e as Error).message}`;
    // On enregistre explicitement « inconnu » : on ne garde pas un ancien « en stock » qui pourrait être faux.
    recordObservation(db, {
      productId: link.product_id,
      retailerId: link.retailer_id,
      storeId: null,
      scope: 'online',
      status: 'unknown',
      url: link.url,
      source: 'product-page:error',
      note: msg,
    });
    db.prepare('UPDATE product_links SET last_checked_at = ?, last_status = ?, last_error = ? WHERE id = ?').run(now, 'unknown', msg, link.id);
    return { linkId: link.id, ok: false, status: 'unknown', error: msg };
  }
}

function absolutize(src: string, base: string) {
  try {
    return new URL(src, base).toString();
  } catch {
    return src;
  }
}

/** Vérifie les liens dont la dernière vérification est plus ancienne que l'intervalle configuré. */
export async function runDueProductLinks(db: DB, http: PoliteHttp): Promise<{ checked: number; errors: number }> {
  const cutoff = new Date(Date.now() - config.checkIntervalMin * 60_000).toISOString();
  const links = db
    .prepare('SELECT * FROM product_links WHERE enabled = 1 AND is_demo = 0 AND (last_checked_at IS NULL OR last_checked_at < ?) ORDER BY last_checked_at')
    .all(cutoff) as LinkRow[];
  if (!links.length) return { checked: 0, errors: 0 };
  const started = nowIso();
  const run = db.prepare('INSERT INTO connector_runs(connector_id, started_at) VALUES (?, ?)').run('product-page', started);
  // Les requêtes sont sérialisées par domaine par PoliteHttp ; on parallélise entre domaines.
  const results = await Promise.all(links.map((l) => checkProductLink(db, http, l)));
  const errors = results.filter((r) => !r.ok).length;
  db.prepare('UPDATE connector_runs SET finished_at = ?, ok = ?, checked = ?, errors = ?, message = ? WHERE id = ?').run(
    nowIso(),
    errors === 0 ? 1 : 0,
    results.length,
    errors,
    results.filter((r) => r.error).map((r) => r.error).slice(0, 3).join(' | ') || null,
    run.lastInsertRowid,
  );
  log.info(`Pages produits : ${results.length} vérifiées, ${errors} erreur(s)`);
  return { checked: results.length, errors };
}
