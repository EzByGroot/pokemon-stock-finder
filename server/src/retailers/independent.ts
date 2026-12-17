import type { RetailerDefinition } from './types.js';

/**
 * Boutiques spécialisées indépendantes (jeux de société, TCG, jouets, mangas…)
 * détectées via OpenStreetMap (shop=games|toys|collector|anime|comics|hobby…).
 */
export const independent: RetailerDefinition = {
  id: 'independant',
  name: 'Boutique spécialisée',
  color: '#a855f7',
  domains: [],
  physicalStores: true,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Boutiques indépendantes (TCG, jeux, jouets, mangas). Ajoutez l'URL de la page produit de leur e-shop si elles en ont un ; sinon signalements.",
  },
};

/** Types de commerces OpenStreetMap susceptibles de vendre du Pokémon TCG. */
export const SPECIALIST_SHOP_TYPES = ['games', 'toys', 'collector', 'anime', 'comics', 'hobby', 'video_games', 'model'];
