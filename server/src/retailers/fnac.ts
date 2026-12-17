import type { RetailerDefinition } from './types.js';

export const fnac: RetailerDefinition = {
  id: 'fnac',
  name: 'Fnac',
  color: '#e1a925',
  website: 'https://www.fnac.com',
  domains: ['fnac.com'],
  physicalStores: true,
  osm: { brand: '^fnac$', name: '^fnac\\b' },
  searchUrl: (q) => `https://www.fnac.com/SearchResult/ResultList.aspx?Search=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Pas d'API publique. Le site est protégé par un anti-robot (les vérifications automatiques peuvent être refusées → « Stock inconnu »). Stock en magasin via signalements.",
  },
};
