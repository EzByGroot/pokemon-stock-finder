import type { RetailerDefinition } from './types.js';

export const lagranderecre: RetailerDefinition = {
  id: 'lagranderecre',
  name: 'La Grande Récré',
  color: '#00a0e1',
  website: 'https://www.lagranderecre.fr',
  domains: ['lagranderecre.fr'],
  physicalStores: true,
  osm: { brand: '^la grande r[ée]cr[ée]', name: '^la grande r[ée]cr[ée]' },
  searchUrl: (q) => `https://www.lagranderecre.fr/recherche?q=${encodeURIComponent(q)}`,
  stock: { online: 'product-page', store: 'user-reports', notes: "Pas d'API publique. Stock en magasin via signalements." },
};
