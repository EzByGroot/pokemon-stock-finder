import type { RetailerDefinition } from './types.js';

export const joueclub: RetailerDefinition = {
  id: 'joueclub',
  name: 'JouéClub',
  color: '#e30613',
  website: 'https://www.joueclub.fr',
  domains: ['joueclub.fr'],
  physicalStores: true,
  osm: { brand: '^jou[ée] ?club', name: '^jou[ée] ?club' },
  searchUrl: (q) => `https://www.joueclub.fr/contenu/resultat-de-recherche-produits.html?searchText=${encodeURIComponent(q)}`,
  stock: { online: 'product-page', store: 'user-reports', notes: "Pas d'API publique. Stock en magasin via signalements." },
};
