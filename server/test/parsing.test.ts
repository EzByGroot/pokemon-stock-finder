import { describe, it, expect } from 'vitest';
import { parseProductPage, mapAvailability } from '../src/connectors/structured-data.js';
import { parseRobots, isAllowed } from '../src/lib/http.js';
import { haversineKm, tilesForBBox, bboxAround } from '../src/lib/geo.js';
import { parseOverpass, buildOverpassQuery } from '../src/stores/overpass.js';
import { guessCategory } from '../src/catalog/categories.js';
import { retailerForUrl, classifyOsmTags } from '../src/retailers/index.js';
import { SPECIALIST_SHOP_TYPES } from '../src/retailers/independent.js';
import * as f from './fixtures.js';

describe('données structurées des pages produits', () => {
  it('lit un JSON-LD en stock avec prix, image et EAN', () => {
    const p = parseProductPage(f.jsonLdInStock);
    expect(p).toMatchObject({ status: 'in_stock', price: 54.99, currency: 'EUR', method: 'json-ld', image: 'https://shop.example/etb.jpg', ean: '0820650558498' });
  });
  it('rupture de stock', () => expect(parseProductPage(f.jsonLdOutOfStock).status).toBe('out_of_stock'));
  it('@graph + AggregateOffer : privilégie l’offre disponible', () => {
    const p = parseProductPage(f.jsonLdGraphAggregate);
    expect(p.status).toBe('limited');
    expect(p.price).toBe(189.9);
  });
  it('précommande → inconnu (jamais « en stock »)', () => {
    const p = parseProductPage(f.jsonLdPreorder);
    expect(p.status).toBe('unknown');
    expect(p.note).toMatch(/Précommande/);
  });
  it('« plus que 2 exemplaires » → stock limité', () => expect(parseProductPage(f.jsonLdLimitedText).status).toBe('limited'));
  it('microdonnées', () => expect(parseProductPage(f.microdata)).toMatchObject({ status: 'out_of_stock', price: 5.99, method: 'microdata' }));
  it('Open Graph', () => expect(parseProductPage(f.openGraph)).toMatchObject({ status: 'in_stock', price: 24.9, method: 'opengraph' }));
  it('aucune donnée → inconnu', () => expect(parseProductPage(f.noData)).toMatchObject({ status: 'unknown', method: 'none' }));
  it('valeurs inconnues → inconnu', () => expect(mapAvailability('Bientôt').status).toBe('unknown'));
});

describe('robots.txt', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /checkout\nDisallow: /*?sort=\nAllow: /checkout/public\n\nUser-agent: BadBot\nDisallow: /', 'PokemonStockFinder');
  it('applique les règles du groupe *', () => {
    expect(isAllowed(rules, '/produit/etb')).toBe(true);
    expect(isAllowed(rules, '/checkout/step1')).toBe(false);
    expect(isAllowed(rules, '/checkout/public/x')).toBe(true);
    expect(isAllowed(rules, '/liste?sort=prix')).toBe(false);
  });
  it('groupe spécifique à notre agent', () => {
    const r = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: PokemonStockFinder\nDisallow: /', 'PokemonStockFinder/0.1');
    expect(isAllowed(r, '/x')).toBe(false);
  });
});

describe('géographie', () => {
  it('distance Paris–Lyon ≈ 392 km', () => expect(haversineKm(48.8566, 2.3522, 45.764, 4.8357)).toBeGreaterThan(385));
  it('tuiles couvrant 200 km', () => expect(tilesForBBox(bboxAround(48.85, 2.35, 200)).length).toBeGreaterThan(20));
});

describe('OpenStreetMap', () => {
  const stores = parseOverpass(f.overpassResponse as never);
  const ids = Object.fromEntries(stores.map((s) => [s.id, s.retailerId]));
  it('classe les enseignes et exclut les formats non pertinents', () => {
    expect(ids['osm:node/1']).toBe('micromania');
    expect(ids['osm:way/2']).toBeUndefined(); // Carrefour City
    expect(ids['osm:way/3']).toBe('carrefour');
    expect(ids['osm:node/4']).toBe('tcg'); // boutique de jeux
    expect(ids['osm:node/5']).toBeUndefined();
    expect(ids['osm:node/6']).toBe('leclerc');
    expect(ids['osm:node/7']).toBeUndefined(); // Drive
    expect(ids['osm:node/8']).toBe('fnac');
    expect(ids['osm:node/9']).toBe('kingjouet');
  });
  it('reconnaît les boutiques TCG', () => {
    const c = (tags: Record<string, string>) => classifyOsmTags(tags, SPECIALIST_SHOP_TYPES);
    expect(c({ shop: 'games', name: 'Le Repaire du Joueur' })).toBe('tcg');
    expect(c({ shop: 'collector', name: 'Collections & Co' })).toBe('tcg');
    expect(c({ shop: 'comics', name: 'Manga Kingdom' })).toBe('independant');
    expect(c({ shop: 'comics', name: 'Manga & TCG Store' })).toBe('tcg');
    expect(c({ shop: 'books', name: 'Cards Hunter' })).toBe('tcg');
    expect(c({ shop: 'variety_store', name: 'Pokéshop Castres' })).toBe('tcg');
    expect(c({ shop: 'variety_store', name: 'Bazar du Centre' })).toBe(null);
    expect(c({ shop: 'variety_store', name: 'Pokémon Corner' })).toBe('tcg');
    expect(c({ shop: 'hobby', games: 'trading_cards;board' })).toBe('tcg');
    expect(c({ shop: 'stationery', name: 'Cards & Gifts' })).toBe(null); // cartes de vœux
    expect(c({ shop: 'toys', name: 'Magic Toys' })).toBe('independant'); // « Magic » seul ne suffit pas
    expect(c({ shop: 'toys', brand: 'King Jouet', name: 'King Jouet' })).toBe('kingjouet');
  });
  it('adresse composée', () => expect(stores.find((s) => s.id === 'osm:node/1')).toMatchObject({ address: '10 Rue de Rivoli', city: 'Paris' }));
  it('requête Overpass sans motifs incompatibles POSIX', () => {
    const q = buildOverpassQuery({ south: 48, west: 2, north: 49, east: 3 });
    expect(q).not.toMatch(/\\b|\[ée\]/);
    expect(q).toContain('(48.0000,2.0000,49.0000,3.0000)');
  });
});

describe('divers', () => {
  it('devine la catégorie', () => {
    expect(guessCategory("Pokémon Coffret Dresseur d'Elite EV09")).toBe('etb');
    expect(guessCategory('Display 36 boosters Méga-Évolution')).toBe('display');
    expect(guessCategory('Coffret Ultra Premium Mew')).toBe('upc');
    expect(guessCategory('Pokébox Gardevoir')).toBe('pokebox');
  });
  it('reconnaît l’enseigne depuis une URL', () => {
    expect(retailerForUrl('https://www.fnac.com/a123/etb').id).toBe('fnac');
    expect(retailerForUrl('https://www.e.leclerc/fp/xyz').id).toBe('leclerc');
    expect(retailerForUrl('https://boutique-tcg.fr/p/1').id).toBe('web:boutique-tcg.fr');
  });
});
