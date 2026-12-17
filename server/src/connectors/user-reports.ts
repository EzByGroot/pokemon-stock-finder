import type { DB } from '../db/index.js';
import { recordObservation } from '../stock/record.js';
import type { ConnectorInfo, StockStatus } from './types.js';
import { getStore } from '../stores/service.js';

export const userReportsConnectorInfo: ConnectorInfo = {
  id: 'user-report',
  name: 'Signalements en magasin',
  kind: 'store',
  status: 'active',
  description:
    "Stock constaté en magasin (rayon, appel, ticket) saisi par l'utilisateur. Seule source fiable de stock en magasin pour les enseignes sans API. Chaque signalement est daté et identifié comme tel.",
};

export function reportStoreStock(
  db: DB,
  input: { productId: string; storeId: string; status: StockStatus; price?: number | null; note?: string | null },
) {
  const store = getStore(db, input.storeId);
  if (!store) throw new Error('Magasin introuvable');
  return recordObservation(db, {
    productId: input.productId,
    retailerId: store.retailer_id,
    storeId: store.id,
    scope: 'store',
    status: input.status,
    price: input.price ?? null,
    currency: 'EUR',
    source: 'user-report',
    note: input.note ?? null,
    isDemo: !!store.is_demo,
  });
}
