import type { RetailerDefinition } from './types.js';

export const action: RetailerDefinition = {
  id: 'action',
  name: 'Action',
  color: '#0071ce',
  website: 'https://www.action.com/fr-fr',
  domains: ['action.com'],
  physicalStores: true,
  osm: { brand: '^action$' },
  stock: { online: 'none', store: 'user-reports', notes: 'Vend parfois des boosters/blisters en magasin. Pas de vente en ligne ni d\'API : signalements uniquement.' },
};
