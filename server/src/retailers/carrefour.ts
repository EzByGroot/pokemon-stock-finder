import type { RetailerDefinition } from './types.js';

export const carrefour: RetailerDefinition = {
  id: 'carrefour',
  name: 'Carrefour',
  color: '#1e5bc6',
  website: 'https://www.carrefour.fr',
  domains: ['carrefour.fr'],
  physicalStores: true,
  // Hypermarchés et Carrefour Market ; les formats de proximité vendent rarement du TCG.
  osm: { brand: '^carrefour( market)?$', name: '^carrefour( market)?\\b', exclude: 'city|express|contact|proxi|drive|montagne|bio' },
  searchUrl: (q) => `https://www.carrefour.fr/s?q=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes: "Pas d'API publique. Stock en magasin via signalements.",
  },
};
