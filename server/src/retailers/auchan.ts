import type { RetailerDefinition } from './types.js';

export const auchan: RetailerDefinition = {
  id: 'auchan',
  name: 'Auchan',
  color: '#e2001a',
  website: 'https://www.auchan.fr',
  domains: ['auchan.fr'],
  physicalStores: true,
  osm: { brand: '^auchan', name: '^auchan', exclude: 'piéton|pieton|drive|station|piccolo' },
  pokemonUrl: 'https://www.auchan.fr/marques/pokemon/ca-55409',
  searchUrl: (q) => `https://www.auchan.fr/recherche?text=${encodeURIComponent(q)}`,
  stock: { online: 'product-page', store: 'user-reports', notes: "Pas d'API publique. Stock en magasin via signalements." },
};
