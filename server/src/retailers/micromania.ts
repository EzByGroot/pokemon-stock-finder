import type { RetailerDefinition } from './types.js';

export const micromania: RetailerDefinition = {
  id: 'micromania',
  name: 'Micromania-Zing',
  color: '#e4002b',
  website: 'https://www.micromania.fr',
  domains: ['micromania.fr'],
  physicalStores: true,
  osm: { brand: '^micromania', name: '^micromania' },
  pokemonUrl: 'https://www.micromania.fr/c/cartespokemon',
  searchUrl: (q) => `https://www.micromania.fr/search?q=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Pas d'API publique de stock. La disponibilité « retrait magasin » est affichée sur le site mais via des appels internes non documentés : non utilisés. Stock en ligne via la page produit ; stock en magasin via signalements.",
  },
};
