import type { RetailerDefinition } from './types.js';

export const smyths: RetailerDefinition = {
  id: 'smyths',
  name: 'Smyths Toys',
  color: '#003da5',
  website: 'https://www.smythstoys.com/fr/fr-fr',
  domains: ['smythstoys.com'],
  physicalStores: true,
  osm: { brand: '^smyths', name: '^smyths' },
  pokemonUrl: 'https://www.smythstoys.com/fr/fr-fr/jouets/jeux-de-societe-et-puzzles/cartes-a-collectionner/cartes-pokemon/c/SM1301061101',
  searchUrl: (q) => `https://www.smythstoys.com/fr/fr-fr/search/?text=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Le site propose une vérification de stock par magasin mais aucune API publique documentée : à brancher ici (storeStockConnector) si un accès partenaire est obtenu. En attendant : page produit + signalements.",
  },
};
