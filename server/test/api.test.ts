import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, type DB } from '../src/db/index.js';
import { buildApp } from '../src/app.js';
import { PoliteHttp } from '../src/lib/http.js';
import * as f from './fixtures.js';

const PARIS = { lat: 48.8566, lon: 2.3522 };
let db: DB;
let app: Awaited<ReturnType<typeof buildApp>>['app'];
let page = f.jsonLdOutOfStock;
let shopStatus = 200;
let net: ReturnType<typeof f.fakeFetch>;

beforeEach(async () => {
  db = openDb(':memory:');
  page = f.jsonLdOutOfStock;
  shopStatus = 200;
  net = f.fakeFetch({
    'https://overpass-api.de/': () => ({ body: f.overpassResponse }),
    'https://www.fnac.com/robots.txt': () => ({ body: 'User-agent: *\nDisallow: /panier' }),
    'https://www.fnac.com/': () => ({ status: shopStatus, body: page }),
    'https://www.cultura.com/robots.txt': () => ({ body: 'User-agent: *\nDisallow: /' }),
  });
  const http = new PoliteHttp(db, { fetchFn: net.fn, perHostDelayMs: 0, cacheTtlMs: 0 });
  ({ app } = await buildApp(db, { fetchFn: net.fn, http }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const get = async (url: string) => {
  const r = await app.inject({ method: 'GET', url });
  return { status: r.statusCode, body: r.json() };
};
const send = async (method: 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object) => {
  const r = await app.inject({ method, url, payload });
  return { status: r.statusCode, body: r.json() };
};

describe('magasins', () => {
  it('récupère les magasins OSM, les met en cache et filtre par rayon', async () => {
    const r1 = await get(`/api/stores?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=20`);
    expect(r1.body.coverage.status).toBe('refreshed');
    const names = r1.body.stores.map((s: { name: string }) => s.name);
    expect(names).toContain('Micromania-Zing Châtelet');
    expect(names).not.toContain('King Jouet Lille'); // hors rayon
    expect(r1.body.stores[0].distanceKm).toBeLessThanOrEqual(r1.body.stores[1].distanceKm);
    const overpassCalls = net.calls.filter((c) => c.includes('overpass')).length;
    const r2 = await get(`/api/stores?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=10`);
    expect(r2.body.coverage.status).toBe('ok');
    expect(net.calls.filter((c) => c.includes('overpass')).length).toBe(overpassCalls); // cache
  });

  it('filtre par enseigne', async () => {
    const r = await get(`/api/stores?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=30&retailers=fnac`);
    expect(r.body.stores.every((s: { retailerId: string }) => s.retailerId === 'fnac')).toBe(true);
  });
});

describe('boutiques ajoutées à la main', () => {
  it('ajoute une boutique TCG absente d’OpenStreetMap, puis la supprime', async () => {
    const add = await send('POST', '/api/stores', { name: 'Le Coin des Cartes', kind: 'tcg', lat: PARIS.lat + 0.01, lon: PARIS.lon, phone: '01 23 45 67 89', website: '' });
    expect(add.status).toBe(200);
    expect(add.body.store).toMatchObject({ retailerId: 'tcg', retailerName: 'Boutique TCG', source: 'user' });
    const list = await get(`/api/stores?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=5&retailers=tcg`);
    expect(list.body.stores.map((s: { name: string }) => s.name)).toContain('Le Coin des Cartes');
    expect((await send('POST', '/api/stores', { name: 'x', lat: 1, lon: 1 })).status).toBe(400);
    // Les magasins OpenStreetMap ne peuvent pas être supprimés.
    expect((await send('DELETE', `/api/stores/${encodeURIComponent(list.body.stores.find((s: { source: string }) => s.source === 'osm')?.id ?? 'osm:node/1')}`)).status).toBe(404);
    expect((await send('DELETE', `/api/stores/${encodeURIComponent(add.body.store.id)}`)).status).toBe(200);
    expect((await get(`/api/stores/${encodeURIComponent(add.body.store.id)}`)).status).toBe(404);
  });
});

describe('pages produits, stocks et alertes', () => {
  it('surveille une page produit et notifie un retour en stock (une seule fois)', async () => {
    const productId = 'coffret-dresseur-d-elite-ecarlate-et-violet-aventures-ensemble';
    expect((await get(`/api/products/${productId}`)).status).toBe(200);
    const rule = await send('POST', '/api/alerts', { productId, maxDistanceKm: 20, ...PARIS, includeOnline: true });
    expect(rule.status).toBe(200);

    const add = await send('POST', '/api/links', { url: 'https://www.fnac.com/a1/etb', productId });
    expect(add.body.check).toMatchObject({ ok: true, status: 'out_of_stock' });
    expect((await get('/api/notifications')).body.items).toHaveLength(0);

    page = f.jsonLdInStock;
    const linkId = add.body.link.id;
    await send('POST', `/api/links/${linkId}/check`);
    let notifs = (await get('/api/notifications')).body;
    expect(notifs.items).toHaveLength(1);
    expect(notifs.items[0].title).toMatch(/En stock/);
    expect(notifs.items[0].body).toMatch(/54,99 €/);

    // Site bloqué → « inconnu », puis de nouveau en stock : pas de seconde alerte.
    shopStatus = 403;
    const blocked = await send('POST', `/api/links/${linkId}/check`);
    expect(blocked.body.check.status).toBe('unknown');
    expect(blocked.body.link.lastError).toMatch(/anti-robot/);
    shopStatus = 200;
    await send('POST', `/api/links/${linkId}/check`);
    notifs = (await get('/api/notifications')).body;
    expect(notifs.items).toHaveLength(1);

    const stock = await get(`/api/stock?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=20&onlyAvailable=1`);
    expect(stock.body.items[0]).toMatchObject({ scope: 'online', status: 'in_stock', price: 54.99, source: 'product-page:json-ld' });
  });

  it('crée le produit depuis la page si aucun produit n’est choisi', async () => {
    page = f.jsonLdInStock.replace("Coffret Dresseur d'Élite Écarlate et Violet – Aventures Ensemble", 'Pokébox Inédite 2026');
    const r = await send('POST', '/api/links', { url: 'https://www.fnac.com/a2/pokebox' });
    expect(r.status).toBe(200);
    const p = await get(`/api/products/${r.body.link.productId}`);
    expect(p.body.product).toMatchObject({ name: 'Pokébox Inédite 2026', category: 'pokebox', source: 'discovered', imageUrl: 'https://shop.example/etb.jpg' });
  });

  it('respecte robots.txt (aucun stock inventé)', async () => {
    const r = await send('POST', '/api/links', { url: 'https://www.cultura.com/p/etb.html', productId: 'bundle-6-boosters-ecarlate-et-violet-151' });
    expect(r.body.check).toMatchObject({ ok: false, status: 'unknown' });
    expect(r.body.check.error).toMatch(/robots\.txt/);
    expect(net.calls.some((c) => c.startsWith('https://www.cultura.com/p/'))).toBe(false);
  });

  it('signalement en magasin : alerte seulement dans le rayon et pour les enseignes choisies', async () => {
    await get(`/api/stores?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=50`);
    const productId = 'display-36-boosters-mega-evolution';
    await send('POST', '/api/alerts', { productId, maxDistanceKm: 5, ...PARIS, retailerIds: ['micromania', 'independant'] });
    // Micromania à ~0,4 km : alerte
    await send('POST', '/api/reports', { productId, storeId: 'osm:node/1', status: 'in_stock', price: 179.9 });
    // Carrefour à ~6 km : hors rayon d'alerte
    await send('POST', '/api/reports', { productId, storeId: 'osm:way/3', status: 'in_stock' });
    // Fnac (enseigne non suivie)
    await send('POST', '/api/reports', { productId, storeId: 'osm:node/8', status: 'limited' });
    const n = (await get('/api/notifications')).body.items;
    expect(n).toHaveLength(1);
    expect(n[0].storeId).toBe('osm:node/1');

    const sorted = await get(`/api/stock?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=50&productId=${productId}&sort=distance`);
    expect(sorted.body.items.map((i: { store: { id: string } }) => i.store.id)).toEqual(['osm:node/1', 'osm:node/8', 'osm:way/3']);
    const byPrice = await get(`/api/stock?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=50&minPrice=100&maxPrice=200`);
    expect(byPrice.body.items).toHaveLength(1);

    const prods = await get(`/api/products?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=50&onlyAvailable=1`);
    expect(prods.body.products.map((p: { id: string }) => p.id)).toEqual([productId]);
    expect(prods.body.products[0].summary).toMatchObject({ inStock: 2, limited: 1, minPrice: 179.9, best: 'in_stock' });
  });

  it('alerte désactivée → aucune notification', async () => {
    await get(`/api/stores?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=20`);
    const productId = 'display-36-boosters-mega-evolution';
    const { body } = await send('POST', '/api/alerts', { productId, maxDistanceKm: 50, ...PARIS });
    await send('PATCH', `/api/alerts/${body.id}`, { enabled: false });
    await send('POST', '/api/reports', { productId, storeId: 'osm:node/1', status: 'in_stock' });
    expect((await get('/api/notifications')).body.items).toHaveLength(0);
  });
});

describe('mode démo', () => {
  it('les données fictives sont marquées et disparaissent une fois le mode désactivé', async () => {
    await send('POST', '/api/demo', PARIS);
    const on = await get(`/api/stock?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=50`);
    expect(on.body.items.length).toBeGreaterThan(0);
    expect(on.body.items.every((i: { isDemo: boolean; store: { name: string } }) => i.isDemo && i.store.name.startsWith('[DÉMO]'))).toBe(true);
    await send('DELETE', '/api/demo');
    const off = await get(`/api/stock?lat=${PARIS.lat}&lon=${PARIS.lon}&radius=50`);
    expect(off.body.items).toHaveLength(0);
  });
});

describe('validation', () => {
  it('rejette des paramètres invalides', async () => {
    expect((await get('/api/stores?lat=abc&lon=2')).status).toBe(400);
    expect((await send('POST', '/api/reports', { productId: 'x', storeId: 'y', status: 'plein' })).status).toBe(400);
  });
});
