import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db/index.js';
import { seedCatalog } from '../src/catalog/seed.js';
import sharp from 'sharp';
import { PoliteHttp } from '../src/lib/http.js';
import { resolveProductImages, titleMatches } from '../src/catalog/images.js';

describe('photos produits', () => {
  it('ne garde que les pages Poképédia du bon produit', () => {
    expect(titleMatches("Coffret Dresseur d'élite Méga-Évolution Règne Delta", 'etb', 'Règne Delta', "Coffret Dresseur d'Élite Méga-Évolution – Règne Delta")).toBe(true);
    expect(titleMatches('Méga-Évolution Règne Delta', 'etb', 'Règne Delta', 'x')).toBe(false);
    expect(titleMatches("Coffret Dresseur d'élite Méga-Évolution Nuit Noire", 'etb', 'Règne Delta', 'x')).toBe(false);
    expect(titleMatches('Bundle Écarlate et Violet 151', 'bundle', '151', 'Bundle 6 boosters Écarlate et Violet – 151')).toBe(true);
    expect(titleMatches("Coffret Dresseur d'élite Méga-Évolution", 'etb', 'Méga-Évolution', "Coffret Dresseur d'Élite Méga-Évolution (Méga-Gardevoir)")).toBe(false);
    expect(titleMatches('Display Règne Delta', 'booster', 'Règne Delta', 'Booster Méga-Évolution – Règne Delta')).toBe(false);
  });

  it('télécharge la photo trouvée, puis la réutilise sans requête', async () => {
    const db = openDb(':memory:');
    seedCatalog(db);
    const png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c33' } }).png().toBuffer();
    let calls = 0;
    const fetchFn = (async (url: string) => {
      calls++;
      const u = String(url);
      if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
      if (u.includes('api.php')) {
        const sp = new URL(u).searchParams;
        const q = sp.get('gsrsearch') ?? '';
        if (sp.get('gsrnamespace') === '6') {
          const pages = q.startsWith('Booster') && q.includes('Règne Delta')
            ? [
                { title: 'Fichier:Booster Méga-Évolution Règne Delta Verso.png', index: 1, imageinfo: [{ thumburl: 'https://www.pokepedia.fr/images/thumb/verso.png', mime: 'image/png' }] },
                { title: 'Fichier:Booster Méga-Évolution Règne Delta Méga-Rayquaza.png', index: 2, imageinfo: [{ thumburl: 'https://www.pokepedia.fr/images/thumb/booster-rd.png', mime: 'image/png' }] },
              ]
            : [];
          return new Response(JSON.stringify({ query: { pages } }), { headers: { 'content-type': 'application/json' } });
        }
        const pages = q.includes('Règne Delta') && q.startsWith("Coffret Dresseur d'Élite")
          ? [{ title: "Coffret Dresseur d'élite Méga-Évolution Règne Delta", index: 1, thumbnail: { source: 'https://www.pokepedia.fr/images/thumb/etb-rd.png' } }]
          : [{ title: 'Méga-Évolution Règne Delta', index: 1, thumbnail: { source: 'https://www.pokepedia.fr/images/logo.png' } }];
        return new Response(JSON.stringify({ query: { pages } }), { headers: { 'content-type': 'application/json' } });
      }
      if (u.endsWith('.png')) return new Response(png, { headers: { 'content-type': 'image/png' } });
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const http = new PoliteHttp(db, { fetchFn, perHostDelayMs: 0 });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'psf-img-'));
    await resolveProductImages(db, http, path.join(out, 'none.json'), out);
    const etb = db.prepare("SELECT image_url FROM products WHERE id = 'coffret-dresseur-d-elite-mega-evolution-regne-delta'").get() as { image_url: string };
    expect(etb.image_url).toBe('products/coffret-dresseur-d-elite-mega-evolution-regne-delta.webp');
    expect((await sharp(fs.readFileSync(path.join(out, etb.image_url))).metadata()).width).toBe(640);
    // Le booster prend la photo du fichier « Booster … », jamais le verso ni le logo de l'extension.
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'products', 'index.json'), 'utf8'));
    expect(manifest['booster-mega-evolution-regne-delta'].source).toContain('Méga-Rayquaza');
    // Le display n'a pas de photo sûre : il garde le logo.
    const display = db.prepare("SELECT image_url FROM products WHERE id = 'display-36-boosters-mega-evolution-regne-delta'").get() as { image_url: string };
    expect(display.image_url).not.toContain('products/');

    // Deuxième passage : photo réutilisée, produits sans photo pas redemandés avant 24 h.
    const db2 = openDb(':memory:');
    seedCatalog(db2);
    calls = 0;
    await resolveProductImages(db2, new PoliteHttp(db2, { fetchFn, perHostDelayMs: 0 }), path.join(out, 'none.json'), out);
    expect(calls).toBe(0);
    // Ancienne photo non optimisée en cache : convertie sur place, sans requête ; fichiers inutiles supprimés.
    expect(fs.readdirSync(path.join(out, 'products')).filter((f) => !f.endsWith('.webp') && f !== 'index.json')).toEqual([]);
    expect((db2.prepare("SELECT image_url FROM products WHERE id = 'coffret-dresseur-d-elite-mega-evolution-regne-delta'").get() as { image_url: string }).image_url).toContain('products/');
  });
});

describe('règles de correspondance resserrées', () => {
  const sets = ['Méga-Évolution', 'Poings Fluides', 'Méga-Évolution Poings Fluides', '151', 'Règne Delta'];
  it('refuse une autre extension de la même série', () => {
    expect(titleMatches('Booster Méga-Évolution Poings Fluides Méga-Lucario Z', 'booster', 'Méga-Évolution', 'Booster Méga-Évolution', sets)).toBe(false);
    expect(titleMatches('Booster Méga-Évolution Règne Delta Méga-Rayquaza', 'booster', 'Règne Delta', 'Booster Méga-Évolution – Règne Delta', sets)).toBe(true);
  });
  it('exige les mots propres au produit (Pokémon mis en avant)', () => {
    expect(titleMatches('Collection poster Écarlate et Violet 151', 'collection', '151', 'Coffret Collection Électhor-ex – Écarlate et Violet 151', sets)).toBe(false);
    expect(titleMatches('Collection Électhor-ex Écarlate et Violet 151', 'collection', '151', 'Coffret Collection Électhor-ex – Écarlate et Violet 151', sets)).toBe(true);
    expect(titleMatches('Collection Ultra-Premium Écarlate et Violet 151 Mew', 'upc', '151', 'Coffret Ultra Premium Mew – Écarlate et Violet 151', sets)).toBe(true);
  });
});

describe('extension de base « Méga-Évolution »', () => {
  it('ne prend pas le booster d’une extension inconnue de la même série', () => {
    expect(titleMatches('Booster Méga-Évolution Poings Fluides Méga-Lucario Z', 'booster', 'Méga-Évolution', 'Booster Méga-Évolution')).toBe(false);
    expect(titleMatches('Booster Méga-Évolution Méga-Gardevoir', 'booster', 'Méga-Évolution', 'Booster Méga-Évolution')).toBe(true);
    expect(titleMatches("Coffret Dresseur d'élite Méga-Évolution Méga-Lucario", 'etb', 'Méga-Évolution', "Coffret Dresseur d'Élite Méga-Évolution (Méga-Lucario)")).toBe(true);
  });

  it("passe à la boutique suivante si la première refuse, puis ne réinterroge pas avant un jour", async () => {
    const db = openDb(':memory:');
    seedCatalog(db);
    const png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c33' } }).png().toBuffer();
    const hits: string[] = [];
    const fetchFn = (async (url: string) => {
      const u = String(url);
      hits.push(u);
      if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
      if (u.includes('api.php')) return new Response(JSON.stringify({ query: { pages: [] } }), { headers: { 'content-type': 'application/json' } });
      if (u === 'https://a.test/p') return new Response('<meta property="og:image" content="/img/a.png">', { headers: { 'content-type': 'text/html' } });
      if (u === 'https://a.test/img/a.png') return new Response('refusé', { status: 403 });
      if (u === 'https://b.test/p') return new Response('<meta property="og:image" content="https://b.test/b.png">', { headers: { 'content-type': 'text/html' } });
      if (u === 'https://b.test/b.png') return new Response(png, { headers: { 'content-type': 'image/png' } });
      if (u === 'https://c.test/p') return new Response('bloqué', { status: 403 });
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'psf-img-'));
    const ov = path.join(out, 'ov.json');
    const id = 'display-36-boosters-mega-evolution-regne-delta';
    const other = 'bundle-6-boosters-mega-evolution-regne-delta';
    const legacy = 'booster-mega-evolution';
    const legacySrc = [{ page: 'https://d.test/p' }];
    fs.writeFileSync(ov, JSON.stringify({ [id]: [{ page: 'https://a.test/p' }, { page: 'https://b.test/p' }], [other]: [{ page: 'https://c.test/p' }], [legacy]: legacySrc }));
    // Photo téléchargée par une ancienne version (PNG lourd) + fichier orphelin.
    fs.mkdirSync(path.join(out, 'products'));
    fs.writeFileSync(path.join(out, 'products', `${legacy}.png`), png);
    fs.writeFileSync(path.join(out, 'products', 'ancienne-photo.jpg'), png);
    fs.writeFileSync(path.join(out, 'products', 'index.json'), JSON.stringify({ [legacy]: { file: `${legacy}.png`, source: `${JSON.stringify(legacySrc)} → https://d.test/p` } }));
    await resolveProductImages(db, new PoliteHttp(db, { fetchFn, perHostDelayMs: 0 }), ov, out);
    const row = db.prepare('SELECT image_url FROM products WHERE id = ?').get(id) as { image_url: string };
    expect(row.image_url).toMatch(/^products\//);
    const meta = await sharp(fs.readFileSync(path.join(out, row.image_url))).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 640, 480]);
    const m = JSON.parse(fs.readFileSync(path.join(out, 'products', 'index.json'), 'utf8'));
    expect(m[id].source).toContain('https://b.test/p');
    expect(m[other].missingSince).toBeTruthy();
    expect(m[legacy].file).toBe(`${legacy}.webp`);
    expect(hits.some((h) => h.includes('d.test'))).toBe(false);
    expect(fs.readdirSync(path.join(out, 'products')).sort()).toEqual([`${id}.webp`, `${legacy}.webp`, 'index.json'].sort());

    // Deuxième passage : la page bloquée n'est pas redemandée (attente d'un jour).
    hits.length = 0;
    const db2 = openDb(':memory:');
    seedCatalog(db2);
    await resolveProductImages(db2, new PoliteHttp(db2, { fetchFn, perHostDelayMs: 0 }), ov, out);
    expect(hits.filter((h) => h.includes('.test/'))).toEqual([]);
  });
});
