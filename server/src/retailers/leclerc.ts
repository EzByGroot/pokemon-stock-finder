import type { RetailerDefinition } from './types.js';

export const leclerc: RetailerDefinition = {
  id: 'leclerc',
  name: 'E.Leclerc',
  color: '#0067b1',
  website: 'https://www.e.leclerc',
  domains: ['e.leclerc', 'leclerc.com'],
  physicalStores: true,
  osm: { brand: '^(e\\.? ?leclerc|espace culturel e\\.? ?leclerc)$', name: '^(e\\.? ?leclerc|espace culturel)', exclude: 'drive|station|location|voyages|optique' },
  pokemonUrl: 'https://www.e.leclerc/cat/cartes-pokemon',
  searchUrl: (q) => `https://www.e.leclerc/recherche?q=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes: "Chaque magasin Leclerc est indépendant ; pas d'API publique. Stock en magasin via signalements.",
  },
};
