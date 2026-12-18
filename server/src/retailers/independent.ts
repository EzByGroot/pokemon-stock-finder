import type { RetailerDefinition } from './types.js';

/**
 * Autres boutiques indépendantes susceptibles de vendre du Pokémon TCG (jouets, mangas,
 * loisirs créatifs, jeux vidéo…), détectées via OpenStreetMap. Les boutiques de jeux et de
 * cartes ont leur propre catégorie : « Boutique TCG » (tcg.ts).
 */
export const independent: RetailerDefinition = {
  id: 'independant',
  name: 'Jouets, mangas & loisirs',
  color: '#a855f7',
  domains: [],
  physicalStores: true,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Boutiques indépendantes (jouets, mangas, loisirs). Ajoutez l'URL de la page produit de leur e-shop si elles en ont un ; sinon signalements.",
  },
};

/** Types de commerces OpenStreetMap susceptibles de vendre du Pokémon TCG. */
export const SPECIALIST_SHOP_TYPES = ['games', 'toys', 'collector', 'anime', 'comics', 'hobby', 'video_games', 'model'];
