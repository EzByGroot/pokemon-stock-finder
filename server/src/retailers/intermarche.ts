import type { RetailerDefinition } from './types.js';

export const intermarche: RetailerDefinition = {
  id: 'intermarche',
  name: 'Intermarché',
  color: '#d6001c',
  website: 'https://www.intermarche.com',
  domains: ['intermarche.com'],
  physicalStores: true,
  osm: { brand: '^intermarch[ée]', name: '^intermarch[ée]', exclude: 'contact|express|drive' },
  searchUrl: (q) => `https://www.intermarche.com/recherche/${encodeURIComponent(q)}`,
  stock: { online: 'none', store: 'user-reports', notes: "Pas de vente en ligne de TCG ni d'API. Stock en magasin via signalements." },
};
