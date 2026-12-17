import type { RetailerDefinition } from './types.js';

export const amazon: RetailerDefinition = {
  id: 'amazon',
  name: 'Amazon.fr',
  color: '#ff9900',
  website: 'https://www.amazon.fr',
  domains: ['amazon.fr'],
  physicalStores: false,
  searchUrl: (q) => `https://www.amazon.fr/s?k=${encodeURIComponent(q)}`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes:
      "Vente en ligne uniquement. L'API officielle (Product Advertising API) exige un compte Partenaires Amazon actif ; les pages produits sont souvent refusées aux robots → « Stock inconnu ».",
  },
};
