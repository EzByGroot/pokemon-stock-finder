import type { RetailerDefinition } from './types.js';

export const systemeu: RetailerDefinition = {
  id: 'systemeu',
  name: 'Super U / Hyper U',
  color: '#e2001a',
  website: 'https://www.coursesu.com',
  searchUrl: (q) => `https://www.coursesu.com/recherche?q=${encodeURIComponent(q)}`,
  domains: ['coursesu.com', 'magasins-u.com'],
  physicalStores: true,
  osm: { brand: '^(super u|hyper u|u express)$', name: '^(super u|hyper u)\\b' },
  stock: { online: 'none', store: 'user-reports', notes: "Pas d'API publique. Stock en magasin via signalements." },
};
