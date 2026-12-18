import type { RetailerDefinition } from './types.js';

/**
 * Boutiques spécialisées TCG / jeux de cartes (indépendantes) : boutiques de jeux
 * (shop=games), de cartes à collectionner (shop=collector) et commerces dont le nom ou
 * les tags OpenStreetMap évoquent les cartes (Pokémon, TCG, Magic, Yu-Gi-Oh!, Lorcana…).
 * Ce sont souvent elles qui reçoivent les produits Pokémon en premier (avant-premières,
 * ligues Pokémon) : elles ont leur propre catégorie et leur propre filtre sur la carte.
 */
export const tcgShop: RetailerDefinition = {
  id: 'tcg',
  name: 'Boutique TCG',
  color: '#22d3ee',
  domains: [],
  physicalStores: true,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Boutiques indépendantes de jeux et de cartes. Pas de stock publié : appelez-les ou passez-y, puis signalez ce que vous constatez. Si elles ont un e-shop, ajoutez la page produit à surveiller.",
  },
};

/** Types de commerces OpenStreetMap classés « Boutique TCG ». */
export const TCG_SHOP_TYPES = ['games', 'collector'];

/** Mots qui désignent clairement une boutique de cartes (nom, marque, description). */
export const TCG_NAME_RE =
  /pok[eé]mon|pok[eé] ?(?:shop|store|cards?|cent(?:er|re)|mart|corner)|\btcg\b|\bccg\b|\bjcc\b|trading ?cards?|cartes? (?:à|a) collectionner|yu-?gi-?oh|lorcana|magic:? the gathering|\bmtg\b|card ?(?:shop|game|store)/i;

/** « Card(s) » tout seul : boutique de cartes… ou de cartes de vœux. Pas pour ces commerces-là. */
const CARDS_RE = /\bcards?\b/i;
const NOT_TCG_SHOPS = new Set(['stationery', 'gift', 'printing', 'copyshop', 'mobile_phone', 'telecommunication', 'party']);

/** Tags OpenStreetMap qui décrivent les cartes vendues (ex. games=trading_cards, collector=cards). */
const TCG_TAG_RE = /card|tcg|ccg/i;

export function isTcgShop(tags: Record<string, string>): boolean {
  const shop = tags.shop ?? '';
  if (TCG_SHOP_TYPES.includes(shop)) return true;
  if (['games', 'collector', 'trade', 'sells'].some((k) => tags[k] && TCG_TAG_RE.test(tags[k]))) return true;
  const text = [tags.name, tags.brand, tags.description, tags['name:fr']].filter(Boolean).join(' ');
  if (TCG_NAME_RE.test(text)) return true;
  return CARDS_RE.test(text) && !NOT_TCG_SHOPS.has(shop);
}

/** Même idée, en expression POSIX pour le pré-filtre Overpass (le classement fin est fait par isTcgShop). */
export const TCG_OVERPASS_NAME_RE =
  'pok.{1,2}mon|pok.{1,2}(shop|store|card|cent|mart|corner)|tcg|ccg|jcc|trading.?cards?|cartes? .{1,2} collectionner|yu.?gi.?oh|lorcana|magic.{1,3}the.gathering|mtg|(^| )cards?( |$)|card.?(shop|game|store)';
