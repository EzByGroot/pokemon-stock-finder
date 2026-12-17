import type { RetailerDefinition } from './types.js';

export const pokemoncenter: RetailerDefinition = {
  id: 'pokemoncenter',
  name: 'Pokémon Center (en ligne)',
  color: '#ffcb05',
  website: 'https://www.pokemoncenter.com/fr-fr',
  domains: ['pokemoncenter.com'],
  physicalStores: false,
  stock: { online: 'product-page', store: 'user-reports', notes: 'Boutique officielle en ligne, pas de magasin en France. Une file d\'attente peut bloquer les vérifications automatiques.' },
};
