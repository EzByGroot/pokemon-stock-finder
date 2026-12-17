import fs from 'node:fs';
import path from 'node:path';
import { openDb } from './db/index.js';
import { seedCatalog } from './catalog/seed.js';
import { syncSetsFromTcgdex } from './catalog/tcgdex.js';
import { addProductLink, listProductRows, serializeProduct, serializeLink } from './catalog/products.js';
import { PoliteHttp } from './lib/http.js';
import { queryStock } from './stock/query.js';
import type { LinkRow } from './connectors/product-page.js';
import { log } from './lib/log.js';
import { resolveProductImages } from './catalog/images.js';

/**
 * Version autonome (GitHub Pages) : vérifie les pages produits listées dans data/links.json
 * et écrit un instantané stock.json lu par l'application dans le navigateur.
 * Exécuté par GitHub Actions toutes les 30 minutes.
 */
export async function exportStatic(linksFile: string, outFile: string) {
  const db = openDb(':memory:');
  seedCatalog(db);
  await syncSetsFromTcgdex(db).catch((e) => log.warn('TCGdex indisponible :', (e as Error).message));
  const http = new PoliteHttp(db, { perHostDelayMs: 5000 });

  // Photos officielles des produits (téléchargées une fois, puis réutilisées depuis le cache).
  try {
    await resolveProductImages(db, http, path.join(path.dirname(linksFile), 'product-images.json'), path.dirname(outFile));
  } catch (e) {
    log.warn('Photos des produits :', (e as Error).message);
  }

  let links: { url: string; productId?: string }[] = [];
  try {
    links = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
  } catch (e) {
    log.warn(`Lecture de ${linksFile} impossible :`, (e as Error).message);
  }
  const errors: { url: string; error: string }[] = [];
  await Promise.all(
    links.map(async (l) => {
      try {
        await addProductLink(db, http, { url: l.url, productId: l.productId || undefined });
      } catch (e) {
        errors.push({ url: l.url, error: (e as Error).message });
      }
    }),
  );

  const linkRows = db.prepare('SELECT * FROM product_links').all() as LinkRow[];
  const snapshot = {
    generatedAt: new Date().toISOString(),
    products: listProductRows(db).map((p) => serializeProduct(p)),
    sets: db.prepare('SELECT id, name, serie, release_date AS releaseDate, logo_url AS logoUrl FROM sets ORDER BY COALESCE(release_date, updated_at) DESC, id DESC').all(),
    online: queryStock(db, {}).filter((i) => i.scope === 'online'),
    links: linkRows.map(serializeLink),
    errors,
  };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(snapshot));
  log.info(`stock.json : ${snapshot.products.length} produits, ${snapshot.online.length} offres en ligne, ${errors.length} lien(s) en erreur`);
  db.close();
}
