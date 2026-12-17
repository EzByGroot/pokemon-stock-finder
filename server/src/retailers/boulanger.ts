import type { RetailerDefinition } from './types.js';

export const boulanger: RetailerDefinition = {
  id: 'boulanger',
  name: 'Boulanger',
  color: '#f39200',
  website: 'https://www.boulanger.com',
  domains: ['boulanger.com'],
  physicalStores: true,
  osm: { brand: '^boulanger$', name: '^boulanger$' },
  searchUrl: (q) => `https://www.boulanger.com/resultats?tr=${encodeURIComponent(q)}`,
  stock: { online: 'product-page', store: 'user-reports', notes: "Pas d'API publique. Stock en magasin via signalements." },
};
