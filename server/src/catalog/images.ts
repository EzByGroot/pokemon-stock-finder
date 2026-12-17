import fs from 'node:fs';
import path from 'node:path';
import type { DB } from '../db/index.js';
import type { PoliteHttp } from '../lib/http.js';
import sharp from 'sharp';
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
  /** Sources imposées (JSON) au moment de l'échec. */
  forced?: string;
  v?: number;
}
type Manifest = Record<string, ManifestEntry>;

const POKEPEDIA_API = 'https://www.pokepedia.fr/api.php';
const RETRY_MISSING_MS = 7 * 24 * 3600_000; // produits sans photo : nouvelle recherche chaque semaine
const RETRY_FORCED_MS = 24 * 3600_000; // sources imposées en échec : nouvel essai chaque jour
/** À incrémenter quand la recherche change : les produits « sans photo » sont alors recherchés à nouveau. */
const RESOLVER_VERSION = 3;
const THUMB = 800; // largeur des miniatures (les originaux dépassent parfois 8 Mo)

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

const SERIES = new Set(['mega evolution', 'ecarlate et violet', 'epee et bouclier', 'soleil et lune', 'noir et blanc', 'diamant et perle']);

/** Mots génériques : tous les autres mots du nom du produit (ex. « Mew », « Électhor ») doivent figurer dans le titre. */
const GENERIC = new Set(
  'coffret dresseur d elite etb display booster boosters bundle collection classeur ultra premium super ecarlate et violet mega evolution de du la le les ex 6 36'.split(' '),
);

export function titleMatches(title: string, category: string, setName: string | null, productName: string, otherSetNames: string[] = []): boolean {
  const t = ` ${norm(title)} `;
  // Le titre ne doit pas désigner une AUTRE extension (ex. « Méga-Évolution » vs « Méga-Évolution Poings Fluides »).
  const own = setName ? norm(setName) : '';
  for (const other of otherSetNames) {
    const o = norm(other);
    // Les noms de série (« Méga-Évolution », « Écarlate et Violet ») figurent dans tous les titres : on les ignore,
    // sauf pour l'extension qui porte exactement ce nom.
    if (!o || o.length < 5 || SERIES.has(o) || o === own || own.includes(o)) continue;
    if (t.includes(` ${o} `)) return false;
  }
  // Extension de base qui porte le nom de la série (« Méga-Évolution ») : tous les titres de la série
  // le contiennent, donc on exige que le reste du titre soit seulement un Pokémon Méga (« Méga-Lucario »),
  // et pas le nom d'une autre extension (« Poings Fluides Méga-Lucario Z »).
  if (SERIES.has(own)) {
    const rest = t.replace(/\b(coffret|dresseur|d|elite|etb|booster|bundle|display|boosters|collection)\b/g, ' ').replace(` ${own} `, ' ').replace(/\s+/g, ' ').trim();
    if (rest && !/^mega [a-z]+( [xy])?$/.test(rest)) return false;
  }
  const setWords = new Set(own.split(' '));
  const specific = norm(productName.replace(/\([^)]*\)/g, ' '))
    .split(' ')
    .filter((w) => w.length > 1 && !GENERIC.has(w) && !setWords.has(w));
  if (!specific.every((w) => t.includes(` ${w}`))) return false;
  const groups = CATEGORY_WORDS[category] ?? [[]];
  if (!groups.some((g) => g.every((w) => t.includes(` ${w}`)))) return false;
  if (setName && !t.includes(` ${norm(setName)} `)) return false;
  // Variante entre parenthèses (ex. « (Méga-Gardevoir) ») : doit aussi apparaître.
  const variant = productName.match(/\(([^)]+)\)/)?.[1];
  if (variant && !t.includes(norm(variant))) return false;
  // Un « display » ne doit pas tomber sur la page d'un booster seul, et inversement.
  if (category === 'booster' && /\b(display|bundle|coffret)\b/.test(t)) return false;
  // Pas de dos de boîte ni d'image de détail.
  if (/\b(verso|dos|contenu|promo)\b/.test(t)) return false;
  return true;
}

/** Requêtes de recherche Poképédia, de la plus précise à la plus large. */
export function searchQueries(name: string, category: string, setName: string | null): string[] {
  const base = name
    .replace(/Écarlate et Violet\s*[–-]\s*/g, 'Écarlate et Violet ')
    .replace(/Méga-Évolution\s*[–-]\s*/g, 'Méga-Évolution ')
    .replace(/\b(6|36) boosters\b/g, '')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Noms utilisés par Poképédia pour certains produits.
  const alias = base
    .replace(/^Coffret Classeur/i, 'Collection classeur')
    .replace(/^Coffret Ultra[ -]Premium/i, 'Collection Ultra-Premium')
    .replace(/^Coffret Collection/i, 'Collection');
  const keyword: Record<string, string> = { etb: "Coffret Dresseur d'élite", booster: 'Booster', bundle: 'Bundle', display: 'Display', upc: 'Ultra-Premium', premium: 'Premium', collection: 'Collection' };
  const short = setName && keyword[category] ? `${keyword[category]} ${setName}` : null;
  return [...new Set([base, alias, short].filter((q): q is string => !!q))];
}

async function pokepediaSearch(http: PoliteHttp, query: string): Promise<{ title: string; image: string }[]> {
  const url = `${POKEPEDIA_API}?action=query&format=json&formatversion=2&generator=search&gsrnamespace=0&gsrlimit=8&gsrsearch=${encodeURIComponent(query)}&prop=pageimages&piprop=thumbnail&pithumbsize=${THUMB}`;
  const r = await http.get(url, { ttlMs: 7 * 24 * 3600_000 });
  const j = JSON.parse(r.body) as { query?: { pages?: { title: string; index: number; thumbnail?: { source: string } }[] } };
  return (j.query?.pages ?? [])
    .filter((p) => p.thumbnail?.source)
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: p.title, image: p.thumbnail!.source }));
}

/** Recherche parmi les fichiers (photos) de Poképédia, ex. « Booster Méga-Évolution Règne Delta Méga-Rayquaza.png ». */
async function pokepediaFiles(http: PoliteHttp, query: string): Promise<{ title: string; image: string }[]> {
  const url = `${POKEPEDIA_API}?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6&gsrlimit=20&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=${THUMB}`;
  const r = await http.get(url, { ttlMs: 7 * 24 * 3600_000 });
  const j = JSON.parse(r.body) as { query?: { pages?: { title: string; index: number; imageinfo?: { thumburl?: string; url?: string; mime?: string }[] }[] } };
  return (j.query?.pages ?? [])
    .filter((p) => p.imageinfo?.[0] && (p.imageinfo[0].mime ?? '').startsWith('image/'))
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: p.title.replace(/^(Fichier|File):/, '').replace(/\.[a-z]+$/i, ''), image: p.imageinfo![0].thumburl ?? p.imageinfo![0].url! }));
}

async function pokepediaPage(http: PoliteHttp, title: string): Promise<string | null> {
  const url = `${POKEPEDIA_API}?action=query&format=json&formatversion=2&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=thumbnail&pithumbsize=${THUMB}&redirects=1`;
  const r = await http.get(url, { ttlMs: 7 * 24 * 3600_000 });
  const j = JSON.parse(r.body) as { query?: { pages?: { thumbnail?: { source: string } }[] } };
  return j.query?.pages?.[0]?.thumbnail?.source ?? null;
}

/** Taille maximale des photos publiées : assez pour un écran de téléphone, légères à charger. */
const MAX_SIDE = 640;
const MIN_SIDE = 150; // en dessous, c'est sans doute une icône ou un logo de boutique, pas une photo de produit

/** Convertit une image en WebP de 640 px maximum (quelques dizaines de Ko au lieu de plusieurs Mo). */
async function optimize(bytes: Buffer): Promise<Buffer> {
  const img = sharp(bytes, { failOn: 'error' });
  const meta = await img.metadata();
  if (!meta.width || !meta.height) throw new Error('pas une image');
  if (Math.max(meta.width, meta.height) < MIN_SIDE) throw new Error(`image trop petite (${meta.width}×${meta.height})`);
  return img
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .webp({ quality: 80 })
    .toBuffer();
}

async function download(http: PoliteHttp, url: string, dir: string, id: string): Promise<string> {
  const { bytes } = await http.getBinary(url);
  const out = await optimize(Buffer.from(bytes));
  const file = `${id}.webp`;
  fs.writeFileSync(path.join(dir, file), out);
  return file;
}

/** Photos téléchargées avant l'optimisation : conversion sur place, sans nouvelle requête. */
async function ensureOptimized(dir: string, file: string, id: string): Promise<string> {
  if (file.endsWith('.webp')) return file;
  const src = path.join(dir, file);
  const out = await optimize(fs.readFileSync(src));
  const next = `${id}.webp`;
  fs.writeFileSync(path.join(dir, next), out);
  fs.rmSync(src);
  return next;
}

/** Candidats dans l'ordre : sources imposées, puis recherche Poképédia. L'appelant essaie de télécharger chacun. */
async function* resolveOne(
  http: PoliteHttp,
  p: { id: string; name: string; category: string; set_name: string | null },
  forced: ImageSource[],
  otherSetNames: string[],
): AsyncGenerator<{ url: string; source: string }> {
  for (const src of forced) {
    try {
      if ('image' in src) yield { url: src.image, source: src.image };
      if ('pokepedia' in src) {
        const img = await pokepediaPage(http, src.pokepedia);
        if (img) yield { url: img, source: `Poképédia : ${src.pokepedia}` };
      }
      if ('page' in src) {
        const r = await http.get(src.page, { ttlMs: 7 * 24 * 3600_000 });
        const img = parseProductPage(r.body).image;
        if (img) yield { url: new URL(img, src.page).href, source: src.page };
        else log.warn(`Photo ${p.id} : pas d'image produit sur ${src.page}`);
      }
    } catch (e) {
      log.warn(`Photo ${p.id} : source ${JSON.stringify(src)} en échec (${(e as Error).message})`);
    }
  }
  const seen: string[] = [];
  for (const q of searchQueries(p.name, p.category, p.set_name)) {
    for (const [kind, search] of [['page', pokepediaSearch], ['fichier', pokepediaFiles]] as const) {
      const results = await search(http, q);
      seen.push(...results.map((r) => r.title));
      const hit = results.find((r) => titleMatches(r.title, p.category, p.set_name, p.name, otherSetNames));
      if (hit) {
        yield { url: hit.image, source: `Poképédia (${kind}) : ${hit.title}` };
        return;
      }
    }
  }
  log.info(`Photo ${p.id} : rien de sûr sur Poképédia (vu : ${[...new Set(seen)].slice(0, 8).join(' | ') || 'aucun résultat'})`);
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
  const otherSetNames = [
    ...new Set([...(db.prepare('SELECT name FROM sets').all() as { name: string }[]).map((r) => r.name), ...products.map((p) => p.set_name ?? '')]),
  ].filter(Boolean);
  let found = 0;
  let fetched = 0;
  for (const p of products) {
    const m = manifest[p.id];
    const forced = overrides[p.id] ?? [];
    const forcedKey = JSON.stringify(forced);
    // Photo déjà téléchargée (et source imposée inchangée) : rien à faire.
    // Photo trouvée automatiquement : on revérifie qu'elle respecte toujours les règles (elles peuvent avoir été resserrées).
    const autoTitle = !forced.length ? m?.source?.match(/^Poképédia(?: \((?:page|fichier)\))? : (.+)$/)?.[1] : undefined;
    const stillValid = !autoTitle || titleMatches(autoTitle, p.category, p.set_name, p.name, otherSetNames);
    if (!stillValid) log.info(`Photo ${p.id} : « ${autoTitle} » ne correspond plus, nouvelle recherche`);
    if (stillValid && m?.file && fs.existsSync(path.join(dir, m.file)) && (!forced.length || m.source === forcedKey || m.source?.startsWith(forcedKey))) {
      try {
        m.file = await ensureOptimized(dir, m.file, p.id);
        update.run(`products/${m.file}`, p.id);
        found++;
        continue;
      } catch (e) {
        log.warn(`Photo ${p.id} : fichier en cache illisible (${(e as Error).message}), nouveau téléchargement`);
      }
    }
    // Rien trouvé récemment : on ne réinterroge pas les sites à chaque publication (toutes les 30 min).
    // Sources imposées : nouvel essai chaque jour, ou tout de suite si la liste a changé.
    const retryMs = forced.length ? RETRY_FORCED_MS : RETRY_MISSING_MS;
    if (m?.missingSince && m.v === RESOLVER_VERSION && (m.forced ?? '[]') === forcedKey && Date.now() - Date.parse(m.missingSince) < retryMs) continue;
    let done = false;
    for await (const hit of resolveOne(http, p, forced, otherSetNames)) {
      try {
        const file = await download(http, hit.url, dir, p.id);
        manifest[p.id] = { file, source: forced.length ? `${forcedKey} → ${hit.source}` : hit.source };
        update.run(`products/${file}`, p.id);
        found++;
        fetched++;
        log.info(`Photo ${p.id} : ${hit.source}`);
        done = true;
        break;
      } catch (e) {
        // Téléchargement refusé ou interrompu : on passe au candidat suivant.
        log.warn(`Photo ${p.id} : téléchargement de ${hit.url} en échec (${(e as Error).message})`);
      }
    }
    if (!done) manifest[p.id] = { missingSince: new Date().toISOString(), v: RESOLVER_VERSION, forced: forcedKey };
  }
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
  // Fichiers qui ne servent plus (ancienne photo écartée, ancien format) : supprimés pour garder le site léger.
  const keep = new Set(['index.json', ...Object.values(manifest).map((e) => e.file).filter(Boolean)]);
  for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.rmSync(path.join(dir, f), { force: true });
  log.info(`Photos : ${found}/${products.length} produits avec photo (${fetched} nouvelle(s))`);
}
