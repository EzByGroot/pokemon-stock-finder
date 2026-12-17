import type { RetailerDefinition } from './types.js';

export const cdiscount: RetailerDefinition = {
  id: 'cdiscount',
  name: 'Cdiscount',
  color: '#2f3191',
  website: 'https://www.cdiscount.com',
  domains: ['cdiscount.com'],
  physicalStores: false,
  searchUrl: (q) => `https://www.cdiscount.com/search/10/${encodeURIComponent(q)}.html`,
  stock: {
    online: 'product-page',
    store: 'user-reports',
    notes: 'Vente en ligne uniquement (pas de magasins). Attention aux vendeurs Marketplace : le prix peut dépasser le prix public.',
  },
};
