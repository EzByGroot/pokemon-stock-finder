import type { RetailerDefinition } from './types.js';

export const cultura: RetailerDefinition = {
  id: 'cultura',
  name: 'Cultura',
  color: '#ff5a00',
  website: 'https://www.cultura.com',
  domains: ['cultura.com'],
  physicalStores: true,
  osm: { brand: '^cultura$', name: '^cultura\\b' },
  searchUrl: (q) => `https://www.cultura.com/search/results?search_query=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes: "Pas d'API publique de stock par magasin. Stock en ligne via la page produit ; stock en magasin via signalements.",
  },
};
