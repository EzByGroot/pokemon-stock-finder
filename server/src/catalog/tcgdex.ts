import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import { config } from '../config.js';
import { log } from '../lib/log.js';

/**
 * Synchronisation des extensions Pokémon TCG (noms français, logos) via l'API
 * publique et gratuite TCGdex (https://tcgdex.dev). Sert à proposer les extensions
 * récentes lors de l'ajout d'un produit et à illustrer les produits.
 */
interface TcgdexSetBrief {
  id: string;
  name: string;
  logo?: string;
  symbol?: string;
}

export async function syncSetsFromTcgdex(db: DB, fetchFn: typeof fetch = fetch): Promise<number> {
  const res = await fetchFn(`${config.tcgdexUrl}/sets`, { headers: { 'User-Agent': config.userAgent }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`TCGdex HTTP ${res.status}`);
  const sets = (await res.json()) as TcgdexSetBrief[];
  const now = nowIso();
  const stmt = db.prepare(
    `INSERT INTO sets(id, name, logo_url, symbol_url, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, logo_url = COALESCE(excluded.logo_url, sets.logo_url),
       symbol_url = COALESCE(excluded.symbol_url, sets.symbol_url), updated_at = excluded.updated_at`,
  );
  db.transaction(() => {
    for (const s of sets) stmt.run(s.id, s.name, s.logo ? `${s.logo}.png` : null, s.symbol ? `${s.symbol}.png` : null, now);
  })();
  // Met à jour les logos des produits du catalogue qui pointent vers une extension connue.
  db.prepare(
    `UPDATE products SET image_url = (SELECT logo_url FROM sets WHERE sets.id = products.set_id)
     WHERE source = 'catalog' AND set_id IS NOT NULL AND (SELECT logo_url FROM sets WHERE sets.id = products.set_id) IS NOT NULL
       AND (image_url IS NULL OR image_url LIKE 'https://assets.tcgdex.net/%')`,
  ).run();
  log.info(`TCGdex : ${sets.length} extensions synchronisées`);
  return sets.length;
}
