import fs from 'node:fs';
import path from 'node:path';
import type { DB } from '../db/index.js';
import type { PoliteHttp } from '../lib/http.js';
import { parseProductPage } from '../connectors/structured-data.js';
import { log } from '../lib/log.js';

/**
 * Photos des produits pour la version gratuite (GitHub Pages).
 *
 * Pour chaque produit du catalogue, on cherche une photo officielle de l'emballage :
 *  1. sources imposées dans data/product-images.json (image directe, page produit, page Poképédia) ;
 *  2. sinon recherche automatique sur Poképédia (encyclopédie Pokémon francophone,
 *     emballages français) via son API MediaWiki : on ne garde une page que si son titre
 *     correspond bien au type de produit ET à l'extension.
 * La photo est téléchargée une fois puis servie avec l'application (dossier products/),
 * avec un manifeste pour ne pas la re-télécharger à chaque exécution.
 */

export type ImageSource = { image: string } | { page: string } | { pokepedia: string };
interface ManifestEntry {
  file?: string;
  source?: string;
  missingSince?: string;
}
type Manifest = Record<string, ManifestEntry>;

const POKEPEDIA_API = 'https://www.pokepedia.fr/api.php';
const RETRY_MISSING_MS = 24 * 3600_000;

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Mots qui doivent figurer dans le titre de la page trouvée, selon la catégorie. */
const CATEGORY_WORDS: Record<string, string[][]> = {
  etb: [['coffret', 'dresseur', 'elite'], ['etb']],
  display: [['display'], ['boite', 'boosters']],
  booster: [['booster']],
  bundle: [['bundle']],
  upc: [['ultra', 'premium']],
  premium: [['premium']],
  collection: [['collection'], ['classeur']],
  coffret: [['coffret']],
  pokebox: [['pokebox'], ['poke', 'box']],
};

export function titleMatches(title: string, category: string, setName: string | null, productName: string): boolean {
  const t = ` ${norm(title)} `;
  const groups = CATEGORY_WORDS[category] ?? [[]];
  if (!groups.some((g) => g.every((w) => t.includes(` ${w}`)))) return false;
  if (setName && !t.includes(` ${norm(setName)} `)) return false;
  // Variante entre parenthèses (ex. « (Méga-Gardevoir) ») : doit aussi apparaître.
  const variant = productName.match(/\(([^)]+)\)/)?.[1];
  if (variant && !t.includes(norm(variant))) return false;
  // Un « display » ne doit pas tomber sur la page d'un booster seul, et inversement.
  if (category === 'booster' && /\b(display|bundle|coffret)\b/.test(t)) return false;
  return true;
}

function searchQuery(name: string, category: string) {
  // Poképédia nomme les produits « Coffret Dresseur d'élite <Extension> », « Bundle <Extension> »…
  return name
    .replace(/Écarlate et Violet\s*[–-]\s*/g, 'Écarlate et Violet ')
    .replace(/Méga-Évolution\s*[–-]\s*/g, 'Méga-Évolution ')
    .replace(/\b6 boosters\b/g, '')
    .replace(/\b36 boosters\b/g, category === 'display' ? 'boosters' : '')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function pokepediaSearch(http: PoliteHttp, query: string): Promise<{ title: string; image: string }[]> {
  const url = `${POKEPEDIA_API}?action=query&format=json&formatversion=2&generator=search&gsrnamespace=0&gsrlimit=8&gsrsearch=${encodeURIComponent(query)}&prop=pageimages&piprop=original`;
  const r = await http.get(url, { ttlMs: 7 * 24 * 3600_000 });
  const j = JSON.parse(r.body) as { query?: { pages?: { title: string; index: number; original?: { source: string } }[] } };
  return (j.query?.pages ?? [])
    .filter((p) => p.original?.source)
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: p.title, image: p.original!.source }));
}

async function pokepediaPage(http: PoliteHttp, title: string): Promise<string | null> {
  const url = `${POKEPEDIA_API}?action=query&format=json&formatversion=2&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=original&redirects=1`;
  const r = await http.get(url, { ttlMs: 7 * 24 * 3600_000 });
  const j = JSON.parse(r.body) as { query?: { pages?: { original?: { source: string } }[] } };
  return j.query?.pages?.[0]?.original?.source ?? null;
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

async function download(http: PoliteHttp, url: string, dir: string, id: string): Promise<string> {
  const { bytes, contentType } = await http.getBinary(url);
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  const ext = EXT[type] ?? (url.match(/\.(jpe?g|png|webp|gif)(\?|$)/i)?.[1].toLowerCase().replace('jpeg', 'jpg') ?? null);
  if (!ext) throw new Error(`pas une image (${contentType ?? 'type inconnu'})`);
  const file = `${id}.${ext}`;
  fs.writeFileSync(path.join(dir, file), bytes);
  return file;
}

async function resolveOne(
  http: PoliteHttp,
  p: { id: string; name: string; category: string; set_name: string | null },
  forced: ImageSource[],
): Promise<{ url: string; source: string } | null> {
  for (const src of forced) {
    try {
      if ('image' in src) return { url: src.image, source: src.image };
      if ('pokepedia' in src) {
        const img = await pokepediaPage(http, src.pokepedia);
        if (img) return { url: img, source: `Poképédia : ${src.pokepedia}` };
      }
      if ('page' in src) {
        const r = await http.get(src.page, { ttlMs: 7 * 24 * 3600_000 });
        const img = parseProductPage(r.body).image;
        if (img) return { url: new URL(img, src.page).href, source: src.page };
      }
    } catch (e) {
      log.warn(`Photo ${p.id} : source ${JSON.stringify(src)} en échec (${(e as Error).message})`);
    }
  }
  const results = await pokepediaSearch(http, searchQuery(p.name, p.category));
  const hit = results.find((r) => titleMatches(r.title, p.category, p.set_name, p.name));
  if (hit) return { url: hit.image, source: `Poképédia : ${hit.title}` };
  log.info(`Photo ${p.id} : rien de sûr sur Poképédia (pages vues : ${results.map((r) => r.title).join(' | ') || 'aucune'})`);
  return null;
}

/**
 * Renseigne image_url (chemin relatif « products/<fichier> ») pour les produits du catalogue.
 * outDir : dossier publié (ex. web/public) ; les photos vont dans outDir/products.
 */
export async function resolveProductImages(db: DB, http: PoliteHttp, overridesFile: string, outDir: string) {
  const dir = path.join(outDir, 'products');
  fs.mkdirSync(dir, { recursive: true });
  const manifestFile = path.join(dir, 'index.json');
  let manifest: Manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  } catch {
    /* premier passage */
  }
  let overrides: Record<string, ImageSource[]> = {};
  try {
    overrides = JSON.parse(fs.readFileSync(overridesFile, 'utf8'));
  } catch {
    /* fichier facultatif */
  }

  const products = db.prepare('SELECT id, name, category, set_name FROM products WHERE is_demo = 0').all() as {
    id: string;
    name: string;
    category: string;
    set_name: string | null;
  }[];
  const update = db.prepare('UPDATE products SET image_url = ? WHERE id = ?');
  let found = 0;
  let fetched = 0;
  for (const p of products) {
    const m = manifest[p.id];
    const forced = overrides[p.id] ?? [];
    const forcedKey = JSON.stringify(forced);
    // Photo déjà téléchargée (et source imposée inchangée) : rien à faire.
    if (m?.file && fs.existsSync(path.join(dir, m.file)) && (!forced.length || m.source === forcedKey || m.source?.startsWith(forcedKey))) {
      update.run(`products/${m.file}`, p.id);
      found++;
      continue;
    }
    if (m?.missingSince && !forced.length && Date.now() - Date.parse(m.missingSince) < RETRY_MISSING_MS) continue;
    try {
      const hit = await resolveOne(http, p, forced);
      if (!hit) {
        manifest[p.id] = { missingSince: new Date().toISOString() };
        continue;
      }
      const file = await download(http, hit.url, dir, p.id);
      manifest[p.id] = { file, source: forced.length ? `${forcedKey} → ${hit.source}` : hit.source };
      update.run(`products/${file}`, p.id);
      found++;
      fetched++;
      log.info(`Photo ${p.id} : ${hit.source}`);
    } catch (e) {
      log.warn(`Photo ${p.id} : échec (${(e as Error).message})`);
      manifest[p.id] = { missingSince: new Date().toISOString() };
    }
  }
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
  log.info(`Photos : ${found}/${products.length} produits avec photo (${fetched} nouvelle(s))`);
}
