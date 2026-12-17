import type { RetailerDefinition } from './types.js';

export const kingjouet: RetailerDefinition = {
  id: 'kingjouet',
  name: 'King Jouet',
  color: '#ffd400',
  website: 'https://www.king-jouet.com',
  domains: ['king-jouet.com'],
  physicalStores: true,
  osm: { brand: '^king jouet', name: '^king jouet' },
  searchUrl: (q) => `https://www.king-jouet.com/resultats.htm?q=${encodeURIComponent(q)}`,
  stock: { online: 'product-page', store: 'user-reports', notes: "Pas d'API publique. Stock en magasin via signalements." },
};
